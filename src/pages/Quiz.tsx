import { useEffect, useMemo, useRef, useState } from "react";
import { useParams } from "react-router-dom";
import CleanQuiz, { type CleanQuizData } from "./CleanQuiz";

const API_URL = import.meta.env.VITE_API_URL || "http://localhost:3002/api";
const DEFAULT_WA_URL = import.meta.env.VITE_WA_URL || "https://chat.whatsapp.com/";

interface QuizOption {
  id: string;
  label: string;
  isMqlAnswer?: boolean;
}

interface QuizQuestion {
  id: string;
  order: number;
  question: string;
  isMqlQuestion?: boolean;
  mqlEventName?: string;
  options: QuizOption[];
}

interface QuizPresentation {
  // true = sem tela de apresentação, o quiz abre direto na pergunta 1.
  disabled?: boolean;
  badgeTitle?: string;
  badgeSubtitle?: string;
  badgeDateLine?: string;
  photoUrl?: string;
  photoMaxHeight?: number | null;
  title?: string;
  titleHighlight?: string;
  titleFontSize?: number | null;
  subtitleBox?: string;
  subtitleBoxFontSize?: number | null;
  // trecho dentro de subtitleBox pra deixar com peso mais forte (font-black,
  // 900) que o resto do texto (que já é font-bold, 700).
  subtitleBoxBold?: string;
  bodyText?: string;
  bodyTextFontSize?: number | null;
  // trecho dentro de bodyText pra deixar com peso mais forte (font-black,
  // 900) que o resto do texto (que é normal, sem peso extra).
  bodyTextBold?: string;
  buttonLabel?: string;
  autoRedirectSeconds?: number | null;
}

interface QuizFinalStep {
  title?: string;
  titleHighlight?: string;
  progressLabel?: string;
  bodyText?: string;
  buttonLabel?: string;
  // segundos que a barra leva animando até 100% — o auto-redirect pro
  // whatsappUrl dispara exatamente quando a animação termina.
  autoRedirectSeconds?: number | null;
}

const DEFAULT_FINAL_AUTO_REDIRECT_SECONDS = 4;
// Ponto de partida da barra na tela final — a pessoa já andou o quiz inteiro
// (a barra do topo mostra isso), aqui é só o trecho "quase lá" que anima até 100%.
const FINAL_BAR_START_PERCENT = 60;

interface QuizData {
  id: string;
  name: string;
  slug: string;
  whatsappUrl?: string | null;
  // Pixel próprio da campanha (opcional) — sem fbAccessToken aqui, esse fica
  // só no backend (é segredo do CAPI, nunca sai pro browser).
  fbPixelId?: string | null;
  // 'clean' = template de fundo branco (CleanQuiz.tsx); vazio/'classic' = este layout.
  template?: "classic" | "clean" | null;
  presentation: QuizPresentation;
  questions: QuizQuestion[];
  finalStep: QuizFinalStep;
}

function getCookie(name: string): string | null {
  const value = `; ${document.cookie}`;
  const parts = value.split(`; ${name}=`);
  if (parts.length === 2) return parts.pop()?.split(";").shift() || null;
  return null;
}

function captureTracking() {
  const params = new URLSearchParams(window.location.search);
  const fbclid = params.get("fbclid");
  const utmSource = params.get("utm_source");
  const utmMedium = params.get("utm_medium");
  const utmCampaign = params.get("utm_campaign");
  const utmContent = params.get("utm_content");
  const utmTerm = params.get("utm_term");

  if (fbclid) localStorage.setItem("fbclid", fbclid);
  // Sem pixel no navegador nesta página, quem chega pela 1ª vez não tem o
  // cookie _fbc. Monta o fbc no formato do Meta (fb.1.<ms do clique>.<fbclid>)
  // no momento em que a pessoa chega do anúncio — é o que casa o Lead do CAPI
  // com o clique. Clique novo (fbclid diferente) gera um fbc novo.
  if (fbclid && localStorage.getItem("fbc_fbclid") !== fbclid) {
    localStorage.setItem("fbc", `fb.1.${Date.now()}.${fbclid}`);
    localStorage.setItem("fbc_fbclid", fbclid);
  }
  if (utmSource) localStorage.setItem("utm_source", utmSource);
  if (utmMedium) localStorage.setItem("utm_medium", utmMedium);
  if (utmCampaign) localStorage.setItem("utm_campaign", utmCampaign);
  if (utmContent) localStorage.setItem("utm_content", utmContent);
  if (utmTerm) localStorage.setItem("utm_term", utmTerm);
  if (!localStorage.getItem("click_id")) {
    localStorage.setItem("click_id", crypto.randomUUID());
  }

  return {
    utmSource: utmSource || localStorage.getItem("utm_source") || undefined,
    utmMedium: utmMedium || localStorage.getItem("utm_medium") || undefined,
    utmCampaign: utmCampaign || localStorage.getItem("utm_campaign") || undefined,
    utmContent: utmContent || localStorage.getItem("utm_content") || undefined,
    utmTerm: utmTerm || localStorage.getItem("utm_term") || undefined,
    fbclid: fbclid || localStorage.getItem("fbclid") || undefined,
    fbc: getCookie("_fbc") || localStorage.getItem("fbc") || undefined,
    fbp: getCookie("_fbp") || undefined,
    clickId: localStorage.getItem("click_id") || undefined,
  };
}

// Container fixo em largura de smartphone (~430px), centralizado — igual no
// desktop e no mobile, com o fundo full-bleed atrás (pedido explícito: o quiz
// nunca "estica" no desktop).
function PhoneFrame({ children }: { children: React.ReactNode }) {
  return (
    <div className="min-h-screen w-full bg-black flex justify-center">
      <div className="w-full max-w-[430px] min-h-screen bg-black text-white relative overflow-hidden">
        {children}
      </div>
    </div>
  );
}

function ProgressBar({ percent, durationMs = 500 }: { percent: number; durationMs?: number }) {
  return (
    <div className="h-1.5 w-full bg-neutral-800 rounded-full overflow-hidden">
      <div
        className="h-full bg-white rounded-full transition-[width] ease-linear"
        style={{ width: `${percent}%`, transitionDuration: `${durationMs}ms` }}
      />
    </div>
  );
}

// highlight é um TRECHO que já aparece dentro de text (ex: text="Como vende
// cabelo todo dia", highlight="vende") — estiliza só esse trecho in place
// (cor por padrão, ou outra classe via highlightClassName), em vez de
// aparecer um texto extra colado no final.
function HighlightedText({
  text,
  highlight,
  highlightClassName = "text-blue-500",
}: {
  text?: string;
  highlight?: string;
  highlightClassName?: string;
}) {
  if (!text) return null;
  if (!highlight) return <>{text}</>;
  const idx = text.indexOf(highlight);
  if (idx === -1) return <>{text}</>;
  return (
    <>
      {text.slice(0, idx)}
      <span className={highlightClassName}>{highlight}</span>
      {text.slice(idx + highlight.length)}
    </>
  );
}

function Badge({ title, subtitle, dateLine }: { title?: string; subtitle?: string; dateLine?: string }) {
  if (!title && !dateLine) return null;
  const [left, right] = (dateLine || "").split("•").map((s) => s.trim());
  return (
    <div className="flex items-stretch justify-between rounded-xl bg-neutral-900 border border-neutral-800 px-4 py-3 text-xs">
      <div>
        {title && <p className="font-bold">{title}</p>}
        {subtitle && <p className="text-neutral-400">{subtitle}</p>}
      </div>
      {dateLine && (
        <div className="flex items-center gap-2 text-right">
          <span className="w-px self-stretch bg-blue-500/60" />
          <p className="text-neutral-200 leading-tight">
            {left}
            {right && (
              <>
                <br />
                {right}
              </>
            )}
          </p>
        </div>
      )}
    </div>
  );
}

type Step = { kind: "presentation" } | { kind: "question"; index: number } | { kind: "final" };

export default function Quiz() {
  const { slug } = useParams();
  // /q/preview: usado pelo builder do CRM dentro de um <iframe> pra mostrar o
  // quiz ao vivo enquanto edita, sem precisar salvar — recebe o JSON do quiz
  // via postMessage em vez de buscar da API (o rascunho não existe no banco).
  const isPreview = slug === "preview";
  const [quiz, setQuiz] = useState<QuizData | null>(null);
  const [error, setError] = useState(false);
  const [rawStep, setStep] = useState<Step>({ kind: "presentation" });
  const [answers, setAnswers] = useState<Record<string, string>>({});
  const [countdown, setCountdown] = useState<number | null>(null);
  const [submitting, setSubmitting] = useState(false);
  const [finalBarPercent, setFinalBarPercent] = useState(FINAL_BAR_START_PERCENT);
  const finishedRef = useRef(false);

  // Apresentação desativada no builder: a etapa inicial vira a pergunta 1.
  const skipPresentation = Boolean(quiz?.presentation.disabled && quiz.questions.length);
  const step = useMemo<Step>(
    () => (skipPresentation && rawStep.kind === "presentation" ? { kind: "question", index: 0 } : rawStep),
    [rawStep, skipPresentation],
  );

  const tracking = useMemo(() => captureTracking(), []);
  const whatsappUrl = quiz?.whatsappUrl || DEFAULT_WA_URL;

  // Sem pixel client-side nessa página — todos os eventos (PageView não
  // disparado aqui, QuizCompleto/Lead/MQL) vão 100% via CAPI (backend,
  // quiz.service.ts / sdr-group-join.service.ts), pra evitar duplicidade
  // e permitir usar o pixel/token certo por quiz sem depender do navegador.

  // Ping de progresso em segundo plano — não bloqueia nem atrasa a navegação
  // do quiz (sem await no chamador, keepalive garante que sobrevive mesmo se
  // a pessoa fechar a aba logo em seguida). Falha silenciosa de propósito:
  // perder um ping não pode nunca travar a experiência de quem responde.
  function sendProgress(questionIndex: number, questionId?: string, optionId?: string) {
    if (isPreview || !quiz) return;
    fetch(`${API_URL}/quiz/${quiz.slug}/progress`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      // fbclid/fbc/fbp só têm uso no backend na 1ª chamada da sessão (dispara
      // o PageView via CAPI) — mandar em toda chamada é inofensivo e mais
      // simples que só incluir na primeira.
      body: JSON.stringify({
        clickId: tracking.clickId,
        questionIndex,
        questionId,
        optionId,
        fbclid: tracking.fbclid,
        fbc: tracking.fbc,
        fbp: tracking.fbp,
        variant: activeVariantKey(),
      }),
      keepalive: true,
    }).catch(() => {});
  }

  // Chave do título por criativo (?v=) em uso — só vale se existir no quiz.
  function activeVariantKey(): string | undefined {
    try {
      const v = (new URLSearchParams(window.location.search).get("v") || "").trim().toLowerCase();
      const list = ((quiz as unknown as { titleVariants?: { key: string; title: string }[] | null })?.titleVariants) || [];
      const hit = v ? list.find((x) => (x.key || "").trim().toLowerCase() === v && x.title) : undefined;
      return hit ? hit.key : undefined;
    } catch {
      return undefined;
    }
  }

  useEffect(() => {
    if (!slug || isPreview) return;
    fetch(`${API_URL}/quiz/${slug}`)
      .then((res) => {
        if (!res.ok) throw new Error("not found");
        return res.json();
      })
      .then((data: QuizData) => setQuiz(data))
      .catch(() => setError(true));
  }, [slug, isPreview]);

  // "started" — abriu o quiz, ainda não respondeu nada. Dispara 1x assim que
  // o quiz carrega, pra medir bounce puro (quem nem começa a responder).
  useEffect(() => {
    if (!quiz || isPreview) return;
    sendProgress(-1);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [quiz, isPreview]);

  // Modo preview: recebe o quiz (ainda não salvo) do builder via postMessage
  // e nunca navega de verdade — "redirectTo" reinicia a demonstração em loop.
  useEffect(() => {
    if (!isPreview) return;
    function handleMessage(event: MessageEvent) {
      if (event.data?.type !== "quiz-preview-data") return;
      setQuiz(event.data.quiz);
    }
    window.addEventListener("message", handleMessage);
    window.parent.postMessage({ type: "quiz-preview-ready" }, "*");
    return () => window.removeEventListener("message", handleMessage);
  }, [isPreview]);

  function redirectTo(url: string) {
    if (isPreview) {
      finishedRef.current = false;
      setAnswers({});
      setSubmitting(false);
      setStep({ kind: "presentation" });
      return;
    }
    window.location.href = url;
  }

  // Auto-redirect direto pro grupo se a pessoa não interagir na apresentação.
  useEffect(() => {
    if (step.kind !== "presentation" || quiz?.template === "clean") return;
    const seconds = quiz?.presentation.autoRedirectSeconds;
    if (!seconds) return;
    setCountdown(seconds);
    const tick = setInterval(() => {
      setCountdown((c) => {
        if (c === null) return null;
        if (c <= 1) {
          redirectTo(whatsappUrl);
          return 0;
        }
        return c - 1;
      });
    }, 1000);
    return () => clearInterval(tick);
  }, [step, quiz, whatsappUrl]);

  // Tela final: a barra anima até 100% e o auto-redirect pro whatsappUrl
  // dispara exatamente quando a animação termina (mesmo tempo configurado).
  // O botão continua funcionando a qualquer momento, adiantando o redirect.
  useEffect(() => {
    if (step.kind !== "final") return;
    const seconds = quiz?.finalStep.autoRedirectSeconds ?? DEFAULT_FINAL_AUTO_REDIRECT_SECONDS;
    setFinalBarPercent(FINAL_BAR_START_PERCENT);
    const raf = requestAnimationFrame(() => setFinalBarPercent(100));
    const timer = setTimeout(() => handleFinish(), seconds * 1000);
    return () => {
      cancelAnimationFrame(raf);
      clearTimeout(timer);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [step, quiz]);

  function goToQuestion(index: number) {
    if (!quiz) return;
    if (index >= quiz.questions.length) {
      setStep({ kind: "final" });
    } else {
      setStep({ kind: "question", index });
    }
  }

  function selectAnswer(question: QuizQuestion, optionId: string, index: number) {
    setAnswers((prev) => ({ ...prev, [question.id]: optionId }));
    sendProgress(index, question.id, optionId);
    setTimeout(() => goToQuestion(index + 1), 250);
  }

  // Guarda respostas específicas no navegador (não no backend) pra uma
  // eventual página final (fora deste componente, ex: Oferta5Fornecedores.tsx)
  // poder personalizar o texto — casamento por palavra-chave na pergunta, não
  // por id/índice, mesmo padrão já usado em getQuizStats() no backend (o
  // texto exato da pergunta pode variar entre edições no builder).
  function savePersonalization() {
    if (!quiz) return;
    const findAnswerByKeyword = (keyword: string): string | undefined => {
      const q = quiz.questions.find((qq) => qq.question.toLowerCase().includes(keyword));
      if (!q) return undefined;
      return q.options.find((o) => o.id === answers[q.id])?.label;
    };
    try {
      localStorage.setItem(
        `quiz_personalization_${quiz.slug}`,
        JSON.stringify({ faturamento: findAnswerByKeyword("fatura"), mudaria: findAnswerByKeyword("mudaria") }),
      );
    } catch {
      // localStorage indisponível (modo privado etc) — personalização vira
      // opcional na página final, não é crítico.
    }
  }

  async function handleFinish() {
    if (!quiz || finishedRef.current) return;
    finishedRef.current = true;

    // Preview não existe no banco — nunca chama o submit real (não dispara
    // evento no Meta nem entra na fila de tracking), só simula o final.
    if (isPreview) {
      redirectTo(whatsappUrl);
      return;
    }

    savePersonalization();
    setSubmitting(true);
    const payload = {
      answers: Object.entries(answers).map(([questionId, optionId]) => ({ questionId, optionId })),
      ...tracking,
    };
    try {
      const res = await fetch(`${API_URL}/quiz/${quiz.slug}/submit`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(payload),
        keepalive: true,
      });
      const data = await res.json().catch(() => null);

      redirectTo(data?.redirectUrl || whatsappUrl);
    } catch {
      redirectTo(whatsappUrl);
    }
  }

  if (error) {
    return (
      <PhoneFrame>
        <div className="flex min-h-screen flex-col items-center justify-center gap-3 px-6 text-center">
          <p className="text-neutral-400 text-sm">Esse quiz não está mais disponível.</p>
        </div>
      </PhoneFrame>
    );
  }

  if (!quiz) {
    return (
      <PhoneFrame>
        <div className="flex min-h-screen items-center justify-center">
          <div className="h-8 w-8 animate-spin rounded-full border-2 border-white/30 border-t-white" />
        </div>
      </PhoneFrame>
    );
  }

  if (quiz.template === "clean") {
    return <CleanQuiz quiz={quiz as unknown as CleanQuizData} isPreview={isPreview} tracking={tracking} />;
  }

  const firstQuestionStep = skipPresentation ? 0 : 1;
  const totalSteps = quiz.questions.length + firstQuestionStep + 1; // apresentação (se houver) + perguntas + final
  const stepIndex = step.kind === "presentation" ? 0 : step.kind === "final" ? totalSteps - 1 : step.index + firstQuestionStep;
  const progressPercent = Math.min(100, Math.round(((stepIndex + 1) / totalSteps) * 100));

  return (
    <PhoneFrame>
      {step.kind !== "presentation" && (
        <div className="px-4 pt-4">
          <ProgressBar percent={progressPercent} />
        </div>
      )}

      {step.kind === "presentation" && (
        <div className="px-4 pt-4 pb-8 flex flex-col gap-4">
          <Badge
            title={quiz.presentation.badgeTitle}
            subtitle={quiz.presentation.badgeSubtitle}
            dateLine={quiz.presentation.badgeDateLine}
          />

          {quiz.presentation.photoUrl && (
            <img
              src={quiz.presentation.photoUrl}
              alt=""
              className="w-full rounded-2xl object-cover"
              style={{ maxHeight: `${quiz.presentation.photoMaxHeight || 340}px` }}
            />
          )}

          <h1
            className="font-extrabold leading-tight"
            style={{ fontSize: `${quiz.presentation.titleFontSize || 30}px` }}
          >
            <HighlightedText text={quiz.presentation.title} highlight={quiz.presentation.titleHighlight} />
          </h1>

          {quiz.presentation.subtitleBox && (
            <div
              className="rounded-lg border border-blue-900/60 bg-blue-950/40 px-4 py-3 font-bold uppercase tracking-tight"
              style={{ fontSize: `${quiz.presentation.subtitleBoxFontSize || 14}px` }}
            >
              <HighlightedText
                text={quiz.presentation.subtitleBox}
                highlight={quiz.presentation.subtitleBoxBold}
                highlightClassName="font-black"
              />
            </div>
          )}

          {quiz.presentation.bodyText && (
            <p
              className="text-neutral-300 whitespace-pre-line leading-relaxed"
              style={{ fontSize: `${quiz.presentation.bodyTextFontSize || 14}px` }}
            >
              <HighlightedText
                text={quiz.presentation.bodyText}
                highlight={quiz.presentation.bodyTextBold}
                highlightClassName="font-black text-white"
              />
            </p>
          )}

          <button
            onClick={() => {
              // Clique real no botão — distinto do sendProgress(-1) que dispara
              // sozinho ao carregar a página (ver useEffect acima). É a métrica
              // de "conectou de verdade" que falta hoje no funil (P1 conta só
              // quem RESPONDE, não quem chega a ver a pergunta).
              sendProgress(0);
              goToQuestion(0);
            }}
            className="mt-2 w-full rounded-xl bg-emerald-600 hover:bg-emerald-500 transition py-4 text-sm font-bold uppercase tracking-wide animate-soft-pulse"
          >
            {quiz.presentation.buttonLabel || "Continuar"}
          </button>

          {countdown !== null && countdown > 0 && (
            <p className="text-center text-xs text-neutral-500">
              Redirecionando pro grupo em {countdown}s se você não continuar
            </p>
          )}
        </div>
      )}

      {step.kind === "question" && (
        <div className="px-4 pt-8 pb-8 flex flex-col gap-4">
          <h2 className="text-xl font-extrabold leading-snug">
            {quiz.questions[step.index].question}
          </h2>
          <div className="flex flex-col gap-3">
            {quiz.questions[step.index].options.map((opt) => (
              <button
                key={opt.id}
                onClick={() => selectAnswer(quiz.questions[step.index], opt.id, step.index)}
                className="flex items-center gap-3 rounded-2xl border border-neutral-700 bg-neutral-900 hover:border-neutral-500 transition px-4 py-4 text-left text-sm"
              >
                <span className="w-5 h-5 rounded-full border-2 border-neutral-500 shrink-0" />
                {opt.label}
              </button>
            ))}
          </div>
        </div>
      )}

      {step.kind === "final" && (
        <div className="px-4 pt-8 pb-8 flex flex-col gap-4">
          <h2 className="text-2xl font-extrabold leading-tight">
            <HighlightedText text={quiz.finalStep.title} highlight={quiz.finalStep.titleHighlight} />
          </h2>

          {quiz.finalStep.progressLabel && (
            <div>
              <div className="flex items-center justify-between text-sm font-bold mb-1.5">
                <span>{quiz.finalStep.progressLabel}</span>
                <span>{finalBarPercent}%</span>
              </div>
              <ProgressBar
                percent={finalBarPercent}
                durationMs={(quiz.finalStep.autoRedirectSeconds ?? DEFAULT_FINAL_AUTO_REDIRECT_SECONDS) * 1000}
              />
            </div>
          )}

          {quiz.finalStep.bodyText && (
            <p className="text-sm text-neutral-300 leading-relaxed">{quiz.finalStep.bodyText}</p>
          )}

          <button
            onClick={handleFinish}
            disabled={submitting}
            className="mt-2 w-full rounded-xl bg-emerald-600 hover:bg-emerald-500 disabled:opacity-60 transition py-4 text-sm font-bold uppercase tracking-wide"
          >
            {submitting ? "Enviando..." : quiz.finalStep.buttonLabel || "Entrar no grupo"}
          </button>
        </div>
      )}
    </PhoneFrame>
  );
}
