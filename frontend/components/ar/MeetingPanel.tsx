'use client';

import { useEffect, useState } from 'react';
import { ChevronRight, RotateCcw, Sparkles } from 'lucide-react';
import type { HuntCharacter } from '../../types/hunt';

/**
 * Seconds the opening meeting holds "Begin Hunt" back so players read the
 * first location's clue and key before starting to walk.
 */
const START_WALK_DELAY_S = 10;

interface MeetingPanelProps {
  character: HuntCharacter;
  canPauseVideo: boolean;
  onReplayVideo: () => void;
  onComplete?: () => void;
}

/**
 * Opening greeting panel shown when the hunt begins: displays the first
 * location's clue, key received, optional video replay, and the 10-second
 * "Begin Hunt" countdown.
 */
export function MeetingPanel({
  character,
  canPauseVideo,
  onReplayVideo,
  onComplete,
}: MeetingPanelProps) {
  const [startCountdown, setStartCountdown] = useState(START_WALK_DELAY_S);

  useEffect(() => {
    setStartCountdown(START_WALK_DELAY_S);
    const id = setInterval(() => {
      setStartCountdown((seconds) => (seconds > 0 ? seconds - 1 : 0));
    }, 1000);
    return () => clearInterval(id);
  }, [character.id]);

  const canStartWalking = startCountdown === 0;

  return (
    <div className="arQuizPanel">
      <span className="arKeyPanelLabel">
        <Sparkles size={12} /> {character.name} meets you here
      </span>
      {character.hint && (
        <p className="arBubbleMetaText" style={{ marginTop: 8 }}>
          {character.hint}
        </p>
      )}
      {character.key && (
        <div className="arBubbleKeyRow" style={{ marginTop: 8 }}>
          <span className="arBubbleMetaLabel">Key received</span>
          <span className="keyChip mono">{character.key}</span>
        </div>
      )}
      <div className="arRevealActions" style={{ marginTop: 10 }}>
        {canPauseVideo && (
          <button
            type="button"
            className="arRevealBtn arRevealReplay"
            onClick={onReplayVideo}
          >
            <RotateCcw size={15} />
            Replay video
          </button>
        )}
        <button
          type="button"
          className={
            canStartWalking
              ? 'arRevealBtn arRevealContinue arRevealContinueReady'
              : 'arRevealBtn arRevealContinue arRevealContinueWaiting'
          }
          onClick={onComplete}
          disabled={!canStartWalking}
        >
          Begin Hunt
          {canStartWalking ? (
            <ChevronRight size={16} />
          ) : (
            <span className="arCountdown mono">{startCountdown}s</span>
          )}
        </button>
      </div>
      <p className="arKeyHelper">
        {canStartWalking
          ? `Follow the clue to ${character.name} and present that key when you get there. Nothing is recorded until you arrive.`
          : `Take a moment to read the clue and the key — you can begin hunting in ${startCountdown}s.`}
      </p>
    </div>
  );
}
