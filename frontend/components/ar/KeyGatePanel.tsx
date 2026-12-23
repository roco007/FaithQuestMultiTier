'use client';

import { KeyRound, Sparkles } from 'lucide-react';

interface KeyGatePanelProps {
  characterName: string;
  keyInput: string;
  onKeyInputChange: (value: string) => void;
  keyError: string | null;
  presenting: boolean;
  onSubmit: () => void;
}

/**
 * Key entry panel docked over the sighted AR character.
 */
export function KeyGatePanel({
  characterName,
  keyInput,
  onKeyInputChange,
  keyError,
  presenting,
  onSubmit,
}: KeyGatePanelProps) {
  return (
    <div className="arKeyPanel">
      <span className="arKeyPanelLabel">
        <KeyRound size={12} /> Sighted — present your key
      </span>
      <form
        className="arKeyForm"
        onSubmit={(event) => {
          event.preventDefault();
          onSubmit();
        }}
      >
        <input
          className="arKeyInput"
          value={keyInput}
          onChange={(e) => onKeyInputChange(e.target.value)}
          placeholder="Key handed over for this location"
          autoComplete="off"
          autoCapitalize="characters"
          spellCheck={false}
          aria-label="Discovery key"
          autoFocus
        />
        <button
          type="submit"
          className="arKeySubmit"
          disabled={presenting || keyInput.trim().length === 0}
        >
          <Sparkles size={15} />
          {presenting ? 'Checking…' : 'Present'}
        </button>
      </form>
      {keyError && (
        <p className="arKeyError" role="alert">
          {keyError}
        </p>
      )}
      <p className="arKeyHelper">
        {`${characterName} stays right here until the right key is presented — the hunt does not move on without it.`}
      </p>
    </div>
  );
}
