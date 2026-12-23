'use client';

import { useCallback, useEffect, useState } from 'react';
import { ListChecks, Sparkles } from 'lucide-react';
import type { HuntQuestion } from '../../types/hunt';
import { isQuestionCorrect } from '../../utils/huntQuestions';
import { playSoundEffect, triggerHaptic } from '../../utils/sound';

interface QuizGatePanelProps {
  stopId: string;
  stopName: string;
  questions: HuntQuestion[];
  /** Invoked once every question passes the instant local check. */
  onAllPassed: () => Promise<void>;
}

/**
 * Reveal-question gate supporting both MCQ and short-answer questions with
 * instant client-side validation (`isQuestionCorrect`).
 */
export function QuizGatePanel({
  stopId,
  stopName,
  questions,
  onAllPassed,
}: QuizGatePanelProps) {
  const [quizIndex, setQuizIndex] = useState(0);
  const [quizChoice, setQuizChoice] = useState<string | null>(null);
  const [quizText, setQuizText] = useState('');
  const [quizError, setQuizError] = useState<string | null>(null);
  const [quizChecking, setQuizChecking] = useState(false);

  // Reset cleanly whenever a new stop enters the quiz gate.
  useEffect(() => {
    setQuizIndex(0);
    setQuizChoice(null);
    setQuizText('');
    setQuizError(null);
    setQuizChecking(false);
  }, [stopId]);

  const quizQuestion = questions[quizIndex] ?? null;
  const quizIsLast = quizQuestion !== null && quizIndex + 1 >= questions.length;
  const quizReady =
    quizQuestion !== null &&
    (quizQuestion.type === 'mcq' ? quizChoice !== null : quizText.trim().length > 0);

  const handleSubmit = useCallback(async () => {
    if (quizChecking || !quizQuestion) return;

    if (!isQuestionCorrect(quizQuestion, quizChoice, quizText)) {
      setQuizError(
        quizQuestion.type === 'mcq'
          ? 'Not the right choice — read the question once more and try again.'
          : "That's not the answer — think it over and try again.",
      );
      triggerHaptic('warning');
      playSoundEffect('wrong');
      return;
    }

    triggerHaptic('success');
    setQuizError(null);
    if (!quizIsLast) {
      playSoundEffect('correct');
      setQuizIndex((idx) => idx + 1);
      setQuizChoice(null);
      setQuizText('');
      return;
    }

    setQuizChecking(true);
    try {
      await onAllPassed();
    } catch (err) {
      setQuizError(err instanceof Error ? err.message : 'Something went wrong — try again.');
      triggerHaptic('warning');
      playSoundEffect('wrong');
    } finally {
      setQuizChecking(false);
    }
  }, [quizChecking, quizQuestion, quizChoice, quizText, quizIsLast, onAllPassed]);

  if (!quizQuestion) return null;

  return (
    <div className="arQuizPanel">
      <span className="arKeyPanelLabel">
        <ListChecks size={12} /> Question {quizIndex + 1} of {questions.length} — answer to unlock
      </span>
      <form
        className="arQuizForm"
        onSubmit={(event) => {
          event.preventDefault();
          if (quizReady) void handleSubmit();
        }}
      >
        <p className="arQuizPrompt">{quizQuestion.prompt}</p>
        {quizQuestion.type === 'mcq' ? (
          <div className="arQuizOptions" role="group" aria-label="Answer options">
            {(quizQuestion.options ?? []).map((option) => (
              <button
                key={option.id}
                type="button"
                className={`arQuizOption${quizChoice === option.id ? ' arQuizOptionOn' : ''}`}
                aria-pressed={quizChoice === option.id}
                onClick={() => {
                  setQuizChoice(option.id);
                  if (quizError) setQuizError(null);
                  triggerHaptic('light');
                }}
              >
                {option.text}
              </button>
            ))}
          </div>
        ) : (
          <input
            className="arQuizInput"
            value={quizText}
            onChange={(e) => {
              setQuizText(e.target.value);
              if (quizError) setQuizError(null);
            }}
            placeholder="Type your answer"
            autoComplete="off"
            autoCapitalize="sentences"
            spellCheck={false}
            aria-label="Answer"
            autoFocus
          />
        )}
        {quizError && (
          <p className="arKeyError" role="alert">
            {quizError}
          </p>
        )}
        <button
          type="submit"
          className="arKeySubmit arQuizSubmit"
          disabled={!quizReady || quizChecking}
        >
          <Sparkles size={15} />
          {quizChecking
            ? 'Checking…'
            : quizIsLast
              ? 'Unlock the reveal'
              : 'Submit answer'}
        </button>
      </form>
      <p className="arKeyHelper">
        Nothing at {stopName} is revealed — no message, no video — until every question is answered
        correctly.
      </p>
    </div>
  );
}
