"use client";

import {
  ArrowLeft, ArrowRight, BarChart3, BookOpen, Check, ChevronRight, CircleAlert,
  Clock3, Download, Gauge, Headphones, MessageCircle, Mic, PenLine, Play,
  RotateCcw, Sparkles, Square, Target, Volume2, X,
} from "lucide-react";
import { FormEvent, useMemo, useState } from "react";
import questionData from "./data/questions.json";

type Level = "A1" | "A2" | "A2+" | "B1" | "B1+" | "B2";
type Skill = "Reading" | "Listening" | "Writing" | "Speaking";
type Result = "strong_correct" | "correct" | "partial" | "incorrect";
type ObjectiveData = { stimulus: string; question: string; options: Record<"A" | "B" | "C" | "D", string>; correct_answer: "A" | "B" | "C" | "D" };
type ProductiveData = { prompt: string; expected_criteria: string };
type Question = {
  question_id: string; objective_id: string; level: Level; gse_band: string; gse_score: number;
  source_skill: Skill; item_skill: Skill; gse_reference: string; vocabulary_reference: string;
  theme: string; subtheme: string; question_data: ObjectiveData | ProductiveData;
};
type AnswerRecord = {
  questionId: string; objectiveId: string; contentSignature: string;
  level: Level; skill: Skill; score: number; rawScore: number; result: Result;
  theme: string; subtheme: string; errorWords: string[];
  action: "move_up" | "move_down" | "stay" | "stabilize"; note: string;
};
type Profile = { name: string; goal: string; selfLevel: Level };
type SpeechRecognitionEventLike = { results: { [index: number]: { [index: number]: { transcript: string } } } };
type SpeechRecognitionLike = {
  lang: string; interimResults: boolean; continuous: boolean;
  onresult: ((event: SpeechRecognitionEventLike) => void) | null; onend: (() => void) | null;
  start: () => void; stop: () => void;
};

const levels: Level[] = ["A1", "A2", "A2+", "B1", "B1+", "B2"];
const skills: Skill[] = ["Reading", "Listening", "Writing", "Speaking"];
const bank = questionData.placement_test as Question[];
const levelDetails: Record<Level, { gse: string; label: string }> = {
  A1: { gse: "22-29", label: "Iniciante" }, A2: { gse: "30-35", label: "Básico" },
  "A2+": { gse: "36-42", label: "Básico avançado" }, B1: { gse: "43-50", label: "Intermediário" },
  "B1+": { gse: "51-58", label: "Intermediário avançado" }, B2: { gse: "59-66", label: "Independente" },
};
const skillMeta: Record<Skill, { label: string; Icon: typeof BookOpen }> = {
  Reading: { label: "Reading", Icon: BookOpen }, Listening: { label: "Listening", Icon: Headphones },
  Writing: { label: "Writing", Icon: PenLine }, Speaking: { label: "Speaking", Icon: MessageCircle },
};

function moveLevel(level: Level, direction: -1 | 1) {
  const index = levels.indexOf(level);
  return levels[Math.max(0, Math.min(levels.length - 1, index + direction))];
}
function readableTheme(value: string) {
  return value.replaceAll("_", " ").replace(/\b\w/g, (letter) => letter.toUpperCase());
}
function hashString(value: string) {
  return [...value].reduce((hash, character) => ((hash * 31) + character.charCodeAt(0)) >>> 0, 0);
}
function normalizeQuestionText(value: string) {
  return value
    .normalize("NFKD")
    .replace(/[\u0300-\u036f]/g, "")
    .replace(/^(audio transcript:|read the text:|read the message:)\s*/i, "")
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, " ")
    .trim();
}
function questionSignature(question: Question) {
  if (isObjective(question)) {
    return `${normalizeQuestionText(question.question_data.stimulus)}|${normalizeQuestionText(question.question_data.question)}`;
  }
  return normalizeQuestionText(question.question_data.prompt);
}
function isObjective(question: Question): question is Question & { question_data: ObjectiveData } {
  return "options" in question.question_data;
}
function evaluateProductiveAnswer(answer: string, level: Level, skill: Skill, theme: string) {
  const words = answer.trim().split(/\s+/).filter(Boolean);
  const unique = new Set(words.map((word) => word.toLowerCase().replace(/[^a-z']/g, ""))).size;
  const lengths: Record<Level, number> = { A1: 8, A2: 14, "A2+": 20, B1: 28, "B1+": 36, B2: 44 };
  const target = skill === "Speaking" ? Math.round(lengths[level] * .75) : lengths[level];
  const lengthScore = Math.min(3, words.length / target * 3);
  const hasVerb = /\b(am|is|are|was|were|have|has|had|do|does|did|go|went|like|want|need|can|could|would|will|work|study|live|play|enjoy)\b/i.test(answer);
  const grammarScore = hasVerb ? 2 : words.length >= 4 ? 1 : 0;
  const vocabularyScore = Math.min(2, unique / Math.max(6, target * .65) * 2);
  const connector = /\b(and|but|because|then|after|before|so|however|although|first|finally)\b/i.test(answer);
  const cohesionScore = connector ? 2 : words.length >= target * .7 ? 1 : 0;
  const mechanicsScore = /[.!?]$/.test(answer.trim()) || skill === "Speaking" ? 1 : .5;
  const score = Math.max(0, Math.min(10, Math.round((lengthScore + grammarScore + vocabularyScore + cohesionScore + mechanicsScore) * 10) / 10));
  const result: Result = score >= 8 ? "strong_correct" : score >= 6 ? "correct" : score >= 4 ? "partial" : "incorrect";
  return { score, result, errorWords: score < 6 ? [readableTheme(theme).toLowerCase()] : [] };
}

export default function PlacementExperience() {
  const [screen, setScreen] = useState<"welcome" | "test" | "result">("welcome");
  const [profile, setProfile] = useState<Profile>({ name: "", goal: "Trabalho", selfLevel: "B1" });
  const [currentLevel, setCurrentLevel] = useState<Level>("B1");
  const [skillIndex, setSkillIndex] = useState(0);
  const [records, setRecords] = useState<AnswerRecord[]>([]);
  const [selectedOption, setSelectedOption] = useState("");
  const [productiveAnswer, setProductiveAnswer] = useState("");
  const [formError, setFormError] = useState("");
  const [isSpeaking, setIsSpeaking] = useState(false);
  const [resultLevel, setResultLevel] = useState<Level>("B1");
  const [sessionSeed, setSessionSeed] = useState(0);

  const currentSkill = skills[skillIndex];
  const usedIds = useMemo(() => new Set(records.map((record) => record.questionId)), [records]);
  const usedObjectives = useMemo(() => new Set(records.map((record) => record.objectiveId)), [records]);
  const usedSignatures = useMemo(() => new Set(records.map((record) => record.contentSignature)), [records]);
  const currentQuestion = useMemo(() => {
    const available = bank.filter((question) =>
      question.item_skill === currentSkill
      && !usedIds.has(question.question_id)
      && !usedObjectives.has(question.objective_id)
      && !usedSignatures.has(questionSignature(question)),
    );
    const targetIndex = levels.indexOf(currentLevel);
    const nearestDistance = Math.min(...available.map((question) => Math.abs(levels.indexOf(question.level) - targetIndex)));
    const candidates = available.filter((question) => Math.abs(levels.indexOf(question.level) - targetIndex) === nearestDistance);
    const selected = candidates[(sessionSeed + records.length * 17 + hashString(`${currentLevel}-${currentSkill}`)) % candidates.length];
    if (!selected) throw new Error("No unique placement questions remain for this session.");
    return selected;
  }, [currentLevel, currentSkill, records.length, sessionSeed, usedIds, usedObjectives, usedSignatures]);
  const lastRecord = records.at(-1);
  const report = useMemo(() => buildReport(records, resultLevel, profile), [records, resultLevel, profile]);

  function startAssessment(event: FormEvent) {
    event.preventDefault();
    if (!profile.name.trim()) { setFormError("Digite seu primeiro nome para continuar."); return; }
    setSessionSeed(window.crypto.getRandomValues(new Uint32Array(1))[0]);
    setCurrentLevel(profile.selfLevel); setResultLevel(profile.selfLevel); setScreen("test"); setFormError("");
  }
  function resetAssessment() {
    window.speechSynthesis?.cancel(); setRecords([]); setCurrentLevel(profile.selfLevel); setResultLevel(profile.selfLevel);
    setSkillIndex(0); setSelectedOption(""); setProductiveAnswer(""); setScreen("welcome");
  }
  function playListening() {
    if (!isObjective(currentQuestion) || !("speechSynthesis" in window)) return;
    const text = currentQuestion.question_data.stimulus.replace(/^Audio transcript:\s*/i, "");
    window.speechSynthesis.cancel(); const utterance = new SpeechSynthesisUtterance(text);
    utterance.lang = "en-US"; utterance.rate = .9; setIsSpeaking(true); utterance.onend = () => setIsSpeaking(false);
    window.speechSynthesis.speak(utterance);
  }
  function captureSpeech() {
    const types = window as unknown as { webkitSpeechRecognition?: new () => SpeechRecognitionLike; SpeechRecognition?: new () => SpeechRecognitionLike };
    const SpeechCtor = types.SpeechRecognition ?? types.webkitSpeechRecognition;
    if (!SpeechCtor) { setFormError("O reconhecimento de voz não está disponível neste navegador. Você pode digitar o que diria."); return; }
    const recognition = new SpeechCtor(); recognition.lang = "en-US"; recognition.interimResults = false; recognition.continuous = false;
    recognition.onresult = (event) => setProductiveAnswer(event.results[0][0].transcript);
    recognition.onend = () => setIsSpeaking(false); setIsSpeaking(true); recognition.start();
  }
  function chooseNextAction(nextRecords: AnswerRecord[], askedLevel: Level, productiveRawScore?: number) {
    const band = nextRecords.filter((record) => record.level === askedLevel);
    const lastTwo = band.slice(-2); const isError = (record: AnswerRecord) => record.score < .6;
    const isStrong = (record: AnswerRecord) => record.result === "strong_correct";
    if (productiveRawScore !== undefined && productiveRawScore <= 3) return { action: "move_down" as const, level: moveLevel(askedLevel, -1), note: "Produção muito abaixo da faixa; confirmando o nível anterior." };
    if (lastTwo.length === 2 && lastTwo.every(isError)) return { action: "move_down" as const, level: moveLevel(askedLevel, -1), note: "Dois erros seguidos; a próxima evidência será de uma faixa abaixo." };
    if (lastTwo.length === 2 && lastTwo.every(isStrong)) return { action: "move_up" as const, level: moveLevel(askedLevel, 1), note: "Dois acertos fortes; aumentando a faixa GSE." };
    const rate = band.reduce((sum, record) => sum + record.score, 0) / Math.max(1, band.length);
    const productiveOk = nextRecords.some((record) => (record.skill === "Writing" || record.skill === "Speaking") && record.rawScore >= 6);
    if (nextRecords.length >= 12 && band.length >= 4 && new Set(nextRecords.map((record) => record.skill)).size === 4 && rate >= .65 && rate <= .84 && productiveOk && !lastTwo.every(isError)) {
      return { action: "stabilize" as const, level: askedLevel, note: "Desempenho consistente entre habilidades; nível estabilizado." };
    }
    return { action: "stay" as const, level: askedLevel, note: rate >= .85 ? "Bom desempenho; coletando mais uma evidência antes de subir." : "Desempenho misto; mantendo a faixa para confirmar." };
  }
  function submitAnswer() {
    const objective = isObjective(currentQuestion);
    if (objective && !selectedOption) { setFormError("Selecione uma alternativa para continuar."); return; }
    if (!objective && productiveAnswer.trim().split(/\s+/).filter(Boolean).length < 2) { setFormError("Responda com pelo menos algumas palavras para continuar."); return; }
    let score = 0, rawScore = 0; let result: Result = "incorrect"; let errorWords: string[] = [];
    if (objective) {
      const correct = selectedOption === currentQuestion.question_data.correct_answer;
      score = correct ? 1 : 0; rawScore = correct ? 10 : 0; result = correct ? "strong_correct" : "incorrect";
      if (!correct) errorWords = [readableTheme(currentQuestion.subtheme).toLowerCase()];
    } else {
      const evaluation = evaluateProductiveAnswer(productiveAnswer, currentQuestion.level, currentSkill, currentQuestion.theme);
      score = evaluation.score / 10; rawScore = evaluation.score; result = evaluation.result; errorWords = evaluation.errorWords;
    }
    const provisional: AnswerRecord = { questionId: currentQuestion.question_id, objectiveId: currentQuestion.objective_id, contentSignature: questionSignature(currentQuestion), level: currentQuestion.level, skill: currentSkill, score, rawScore, result, theme: currentQuestion.theme, subtheme: currentQuestion.subtheme, errorWords, action: "stay", note: "" };
    const decision = chooseNextAction([...records, provisional], currentQuestion.level, objective ? undefined : rawScore);
    const nextRecords = [...records, { ...provisional, action: decision.action, note: decision.note }];
    setRecords(nextRecords); setSelectedOption(""); setProductiveAnswer(""); setFormError(""); setResultLevel(decision.level);
    if (decision.action === "stabilize" || nextRecords.length >= 20) { setScreen("result"); return; }
    setCurrentLevel(decision.level); setSkillIndex((skillIndex + 1) % skills.length);
  }
  function downloadReport() {
    const blob = new Blob([JSON.stringify(report, null, 2)], { type: "application/json" }); const url = URL.createObjectURL(blob);
    const link = document.createElement("a"); link.href = url; link.download = `nivelamento-${profile.name.toLowerCase().replace(/\s+/g, "-") || "resultado"}.json`;
    link.click(); URL.revokeObjectURL(url);
  }

  if (screen === "welcome") return <Welcome profile={profile} setProfile={setProfile} formError={formError} onSubmit={startAssessment} />;
  if (screen === "result") return <Results profile={profile} records={records} report={report} onReset={resetAssessment} onDownload={downloadReport} />;

  const SkillIcon = skillMeta[currentSkill].Icon;
  return (
    <main className="test-shell">
      <header className="test-header">
        <Brand />
        <div className="header-progress"><div><span>Progresso</span><strong>{records.length} de 20</strong></div><div className="progress-track"><span style={{ width: `${Math.round(records.length / 20 * 100)}%` }} /></div></div>
        <button className="icon-button" onClick={resetAssessment} title="Sair da avaliação"><X size={19} /></button>
      </header>
      <div className="test-workspace">
        <aside className="test-sidebar">
          <div className="candidate-block"><span>Candidato</span><strong>{profile.name}</strong><small>Objetivo: {profile.goal}</small></div>
          <div className="level-panel"><span>Faixa em teste</span><div><strong>{currentQuestion.level}</strong><p>GSE {levelDetails[currentQuestion.level].gse}<br />{levelDetails[currentQuestion.level].label}</p></div></div>
          <nav className="skill-rail" aria-label="Ordem das habilidades"><span className="rail-label">Ciclo atual</span>
            {skills.map((skill, index) => { const { Icon } = skillMeta[skill]; const completed = index < skillIndex; const active = skill === currentSkill;
              return <div className={`rail-item ${active ? "active" : ""} ${completed ? "completed" : ""}`} key={skill}><span>{completed ? <Check size={15} /> : <Icon size={16} />}</span><strong>{skill}</strong>{active && <small>Agora</small>}</div>; })}
          </nav>
        </aside>
        <section className="question-stage">
          <div className="question-meta"><span>Questão {records.length + 1}</span><span>{currentQuestion.gse_reference.split("/")[0].trim()}</span><span>{readableTheme(currentQuestion.theme)}</span></div>
          <div className="question-heading"><div className={`skill-icon ${currentSkill.toLowerCase()}`}><SkillIcon size={22} /></div><div><span>{currentSkill}</span><h1>{currentSkill === "Reading" ? "Leia e escolha a melhor resposta." : currentSkill === "Listening" ? "Ouça e responda à pergunta." : currentSkill === "Writing" ? "Escreva sua resposta em inglês." : "Responda em inglês com suas próprias palavras."}</h1></div></div>
          {isObjective(currentQuestion) ? <ObjectiveQuestion question={currentQuestion} skill={currentSkill} selected={selectedOption} setSelected={setSelectedOption} isSpeaking={isSpeaking} playListening={playListening} /> :
            <ProductiveQuestion question={currentQuestion} skill={currentSkill} answer={productiveAnswer} setAnswer={setProductiveAnswer} isSpeaking={isSpeaking} captureSpeech={captureSpeech} />}
          {formError && <p className="form-error stage-error"><CircleAlert size={15} />{formError}</p>}
          <div className="question-footer"><span>Conteúdo: {currentQuestion.vocabulary_reference.replace("English Vocabulary in Use - ", "")}</span><button className="primary-button compact" onClick={submitAnswer}>Enviar resposta <ArrowRight size={18} /></button></div>
        </section>
        <EvidencePanel records={records} lastRecord={lastRecord} />
      </div>
    </main>
  );
}

function Brand() { return <span className="brand" aria-label="Nível"><span className="brand-mark">N</span><span>Nível</span></span>; }
function AppHeader({ right }: { right?: React.ReactNode }) { return <header className="topbar"><Brand />{right ?? <div className="topbar-status"><span className="status-dot" />Avaliação adaptativa</div>}</header>; }

function Welcome({ profile, setProfile, formError, onSubmit }: { profile: Profile; setProfile: (profile: Profile) => void; formError: string; onSubmit: (event: FormEvent) => void }) {
  return <main className="app-shell"><AppHeader /><section className="onboarding-layout">
    <aside className="intro-panel"><p className="eyebrow">Inglês para a vida real</p><h1>Descubra onde começar.</h1><p className="intro-copy">Uma conversa de 20 minutos para entender seu nível, suas forças e os pontos que merecem atenção.</p>
      <div className="assessment-facts"><div><Clock3 size={18} /><span><strong>20 min</strong> em média</span></div><div><Gauge size={18} /><span><strong>GSE + CEFR</strong> como referência</span></div></div>
      <div className="skill-strip">{skills.map((skill) => { const { Icon } = skillMeta[skill]; return <div className="skill-pill" key={skill}><Icon size={17} /><span>{skill}</span></div>; })}</div>
    </aside>
    <form className="onboarding-form" onSubmit={onSubmit}><div className="form-heading"><span className="step-label">Antes de começar</span><h2>Conte um pouco sobre você</h2><p>Isso ajuda a escolher o ponto de partida e tornar as situações mais relevantes.</p></div>
      <label className="field"><span>Como podemos chamar você?</span><input value={profile.name} onChange={(event) => setProfile({ ...profile, name: event.target.value })} type="text" placeholder="Seu primeiro nome" autoComplete="given-name" /></label>
      <fieldset className="field-group"><legend>Qual é o seu principal objetivo?</legend><div className="choice-grid">{["Trabalho", "Viagens", "Cotidiano", "Estudos"].map((option) => <label className="choice" key={option}><input type="radio" name="goal" checked={profile.goal === option} onChange={() => setProfile({ ...profile, goal: option })} /><span>{option}</span></label>)}</div></fieldset>
      <label className="field"><span>Como você descreve seu inglês hoje?</span><select value={profile.selfLevel} onChange={(event) => setProfile({ ...profile, selfLevel: event.target.value as Level })}>
        <option value="A1">Estou começando</option><option value="A2">Consigo lidar com situações simples</option><option value="A2+">Tenho uma base e quero avançar</option><option value="B1">Consigo conversar, mas ainda travo</option><option value="B1+">Converso bem na maioria das situações</option><option value="B2">Me comunico bem e quero ganhar precisão</option>
      </select></label>{formError && <p className="form-error"><CircleAlert size={15} />{formError}</p>}<button className="primary-button" type="submit">Começar avaliação<ArrowRight size={19} /></button><p className="privacy-note">Suas respostas são usadas apenas para montar sua trilha inicial.</p>
    </form></section></main>;
}

function ObjectiveQuestion({ question, skill, selected, setSelected, isSpeaking, playListening }: { question: Question & { question_data: ObjectiveData }; skill: Skill; selected: string; setSelected: (value: string) => void; isSpeaking: boolean; playListening: () => void }) {
  const transcript = question.question_data.stimulus.replace(/^Audio transcript:\s*/i, "");
  return <>{skill === "Listening" ? <div className="audio-player"><button className="audio-button" onClick={playListening} title="Ouvir áudio">{isSpeaking ? <Square size={20} /> : <Play size={20} />}</button><div className="waveform">{Array.from({ length: 28 }, (_, index) => <span key={index} style={{ height: `${18 + (index * 13) % 30}%` }} />)}</div><div><strong>{isSpeaking ? "Reproduzindo" : "Áudio em inglês"}</strong><small>Você pode ouvir novamente</small></div><Volume2 size={18} /><span className="sr-only">{transcript}</span></div> : <blockquote className="reading-stimulus">{question.question_data.stimulus.replace(/^Read (the text|the message):?\s*/i, "")}</blockquote>}
    <h2 className="question-text">{question.question_data.question}</h2><div className="option-list">{Object.entries(question.question_data.options).map(([key, value]) => <button type="button" className={`option ${selected === key ? "selected" : ""}`} onClick={() => setSelected(key)} key={key}><span>{key}</span><strong>{value}</strong>{selected === key && <Check size={18} />}</button>)}</div></>;
}

function ProductiveQuestion({ question, skill, answer, setAnswer, isSpeaking, captureSpeech }: { question: Question & { question_data: ProductiveData }; skill: Skill; answer: string; setAnswer: (value: string) => void; isSpeaking: boolean; captureSpeech: () => void }) {
  return <><div className="productive-prompt"><p>{question.question_data.prompt}</p><span>{skill === "Speaking" ? "Fale por 30-60 segundos" : "Escreva um parágrafo curto"}</span></div><div className="response-box"><textarea value={answer} onChange={(event) => setAnswer(event.target.value)} placeholder={skill === "Speaking" ? "Use o microfone ou digite o que você diria..." : "Write your answer here..."} rows={7} /><div className="response-tools"><span>{answer.trim() ? answer.trim().split(/\s+/).length : 0} palavras</span>{skill === "Speaking" && <button className={`mic-button ${isSpeaking ? "recording" : ""}`} onClick={captureSpeech} type="button" title="Responder usando o microfone"><Mic size={17} />{isSpeaking ? "Ouvindo..." : "Usar microfone"}</button>}</div></div></>;
}

function EvidencePanel({ records, lastRecord }: { records: AnswerRecord[]; lastRecord?: AnswerRecord }) {
  return <aside className="evidence-panel"><div className="evidence-heading"><span>Motor adaptativo</span><h2>Leitura da sessão</h2></div><div className="current-decision"><span className={`decision-icon ${lastRecord?.action ?? "stay"}`}>{lastRecord?.action === "move_up" ? <ArrowRight size={18} /> : lastRecord?.action === "move_down" ? <ArrowLeft size={18} /> : <Gauge size={18} />}</span><div><strong>{lastRecord?.action === "move_up" ? "Subiu uma faixa" : lastRecord?.action === "move_down" ? "Desceu uma faixa" : "Coletando evidências"}</strong><p>{lastRecord?.note ?? "A primeira resposta vai calibrar a próxima pergunta."}</p></div></div>
    <div className="mini-metrics"><div><span>Acertos fortes</span><strong>{records.filter((record) => record.result === "strong_correct").length}</strong></div><div><span>Temas observados</span><strong>{new Set(records.map((record) => record.theme)).size}</strong></div></div>
    <div className="evidence-history"><span>Últimas respostas</span>{records.length === 0 ? <p>Ainda não há evidências registradas.</p> : records.slice(-4).reverse().map((record) => <div key={record.questionId}><span className={`answer-dot ${record.result}`} /><div><strong>{record.skill} · {record.level}</strong><small>{readableTheme(record.theme)}</small></div><b>{record.rawScore === 10 || record.rawScore === 0 ? `${record.rawScore / 10}/1` : `${record.rawScore}/10`}</b></div>)}</div>
  </aside>;
}

type Report = ReturnType<typeof buildReport>;
function Results({ profile, records, report, onReset, onDownload }: { profile: Profile; records: AnswerRecord[]; report: Report; onReset: () => void; onDownload: () => void }) {
  return <main className="app-shell result-shell"><AppHeader right={<button className="icon-button" onClick={onDownload} title="Baixar resultado em JSON"><Download size={18} /></button>} /><section className="result-page">
    <div className="result-intro"><div className="result-kicker"><Check size={16} /> Avaliação concluída</div><h1>{profile.name}, seu ponto de partida é <span>{report.overall_level}</span>.</h1><p>Você já consegue se comunicar em várias situações. A trilha abaixo equilibra avanço com revisões específicas.</p></div>
    <section className="level-summary"><div className="level-badge"><span>CEFR</span><strong>{report.overall_level}</strong></div><div className="summary-stat"><span>Faixa GSE</span><strong>{report.overall_gse_range}</strong></div><div className="summary-stat"><span>Confiança</span><strong>{report.confidence}</strong></div><div className="summary-stat"><span>Evidências</span><strong>{records.length} respostas</strong></div></section>
    <div className="result-grid"><section className="result-section"><SectionTitle eyebrow="Desempenho" title="Perfil por habilidade" icon={<BarChart3 size={21} />} /><div className="skill-results">{skills.map((skill) => { const meta = report.skills[skill], Icon = skillMeta[skill].Icon; return <div className="skill-result" key={skill}><div className="skill-result-name"><span><Icon size={17} /></span><div><strong>{skill}</strong><small>{meta.correct} de {meta.total} evidências positivas</small></div></div><div className="skill-meter"><span style={{ width: `${meta.rate}%` }} /></div><strong className="skill-level">{meta.level}</strong></div>; })}</div></section>
      <section className="result-section"><SectionTitle eyebrow="Trilha sugerida" title="Próximos focos" icon={<Target size={21} />} /><ol className="focus-list">{report.next_learning_focus.map((focus, index) => <li key={focus}><span>{String(index + 1).padStart(2, "0")}</span><strong>{focus}</strong><ChevronRight size={17} /></li>)}</ol></section></div>
    <section className="gaps-section"><SectionTitle eyebrow="Diagnóstico fino" title="Lacunas para revisar" icon={<Sparkles size={21} />} />{report.theme_gaps.length ? <div className="gaps-table">{report.theme_gaps.slice(0, 5).map((gap) => <div className="gap-row" key={gap.theme}><div><strong>{readableTheme(gap.theme)}</strong><span>{gap.errors} {gap.errors === 1 ? "evidência" : "evidências"} de dificuldade</span></div><span className={`priority ${gap.priority}`}>{gap.priority === "high" ? "Alta prioridade" : "Monitorar"}</span><strong>{gap.recommended_action}</strong></div>)}</div> : <p className="empty-state">Nenhuma lacuna recorrente apareceu nesta sessão.</p>}</section>
    <div className="result-actions"><button className="secondary-button" onClick={onReset}><RotateCcw size={18} /> Refazer avaliação</button><button className="primary-button compact" onClick={onDownload}><Download size={18} /> Baixar resultado</button></div>
  </section></main>;
}
function SectionTitle({ eyebrow, title, icon }: { eyebrow: string; title: string; icon: React.ReactNode }) { return <div className="section-title"><div><span>{eyebrow}</span><h2>{title}</h2></div>{icon}</div>; }

function buildReport(records: AnswerRecord[], level: Level, profile: Profile) {
  const skillResults = Object.fromEntries(skills.map((skill) => { const items = records.filter((record) => record.skill === skill); const average = items.reduce((sum, record) => sum + record.score, 0) / Math.max(1, items.length); const skillLevel = average >= .85 ? moveLevel(level, 1) : average < .6 ? moveLevel(level, -1) : level; return [skill, { level: skillLevel, rate: Math.round(average * 100), correct: items.filter((record) => record.score >= .6).length, total: items.length }]; })) as Record<Skill, { level: Level; rate: number; correct: number; total: number }>;
  const gaps = new Map<string, { theme: string; errors: number; error_words: Set<string> }>();
  records.filter((record) => record.score < .6).forEach((record) => { const item = gaps.get(record.theme) ?? { theme: record.theme, errors: 0, error_words: new Set<string>() }; item.errors += 1; record.errorWords.forEach((word) => item.error_words.add(word)); gaps.set(record.theme, item); });
  const themeGaps = [...gaps.values()].sort((a, b) => b.errors - a.errors).map((gap) => ({ theme: gap.theme, error_words: [...gap.error_words], errors: gap.errors, priority: gap.errors >= 2 ? "high" : "low", recommended_action: gap.errors >= 3 ? "Módulo essencial" : gap.errors === 2 ? "Revisão curta" : "Prática espaçada" }));
  const weakest = skills.slice().sort((a, b) => skillResults[a].rate - skillResults[b].rate).slice(0, 2);
  return { student: { name: profile.name, goal: profile.goal }, overall_level: level, overall_gse_range: levelDetails[level].gse, confidence: records.length >= 16 ? "Alta" : records.length >= 10 ? "Média" : "Inicial", skills: skillResults, theme_gaps: themeGaps, next_learning_focus: [...weakest.map((skill) => `${skill}: consolidar a faixa ${skillResults[skill].level}`), themeGaps[0] ? `Revisar ${readableTheme(themeGaps[0].theme).toLowerCase()}` : "Ampliar vocabulário cotidiano"], questions_answered: records.length };
}
