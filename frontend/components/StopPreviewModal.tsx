'use client';

import { useEffect, useState } from 'react';
import {
  CheckCircle2,
  ChevronLeft,
  ChevronRight,
  Eye,
  EyeOff,
  Gift,
  KeyRound,
  ListChecks,
  MapPin,
  Sparkles,
} from 'lucide-react';
import type { HuntCharacter } from '../types/hunt';
import type { CharacterAsset } from '../services/characterAssets';
import {
  brandStyleVars,
  resolveBrandLabel,
  safeLogoUrl,
  type HuntBranding,
} from '../utils/branding';
import { Modal } from './Modal';

const CHARACTER_GLYPHS: Record<HuntCharacter['characterType'], string> = {
  guardian: '🛡️',
  angel: '👼',
  monk: '🧘',
  flame: '🔥',
  oracle: '🔮',
};

interface StopPreviewModalProps {
  open: boolean;
  onClose: () => void;
  characters: HuntCharacter[];
  /** Zero-based index of the stop initially shown when the modal opens. */
  initialIndex: number;
  characterAssets: CharacterAsset[];
  branding: HuntBranding;
  endAnnouncement?: string;
}

/**
 * Compact "Preview as Player" modal for Creator Studio.
 * Shows the opening meeting card, clue, key chip, and quiz layout for any stop
 * so non-technical organizers can review what players see before publishing.
 */
export function StopPreviewModal({
  open,
  onClose,
  characters,
  initialIndex,
  characterAssets,
  branding,
  endAnnouncement,
}: StopPreviewModalProps) {
  const [activeIndex, setActiveIndex] = useState(0);
  const [showAnswers, setShowAnswers] = useState(false);
  const [selectedOptions, setSelectedOptions] = useState<Record<string, string>>({});
  const [draftAnswers, setDraftAnswers] = useState<Record<string, string>>({});

  useEffect(() => {
    if (!open) return;
    const clamped = Math.max(0, Math.min(initialIndex, Math.max(0, characters.length - 1)));
    setActiveIndex(clamped);
    setShowAnswers(false);
    setSelectedOptions({});
    setDraftAnswers({});
  }, [open, initialIndex, characters.length]);

  const stop = characters[activeIndex] ?? null;
  const brandVars = brandStyleVars(branding.primaryColor);
  const logoSrc = safeLogoUrl(branding.logoUrl);
  const brandLabel = resolveBrandLabel(branding);
  const assetName = stop?.characterAssetId
    ? characterAssets.find((asset) => asset.id === stop.characterAssetId)?.name ??
      stop.characterAssetId
    : null;
  const isTreasure = Boolean(stop && (stop.isTreasure || stop.isCongratulations));
  const isFirst = activeIndex === 0;
  const keyLabel = isFirst
    ? 'First key — handed out when the hunt opens'
    : 'Key in hand — handed over at previous stop';

  return (
    <Modal
      open={open}
      onClose={onClose}
      title="Preview as Player"
      icon={<Eye size={18} />}
      accentColor="var(--sky)"
    >
      {!stop ? (
        <p className="cardSubtitle">Add a location first to preview how it looks to players.</p>
      ) : (
        <div style={brandVars}>
          {/* Stop switcher strip */}
          {characters.length > 1 && (
            <div className="previewStopStrip" role="tablist" aria-label="Choose stop to preview">
              {characters.map((candidate, idx) => (
                <button
                  key={candidate.id}
                  type="button"
                  role="tab"
                  aria-selected={idx === activeIndex}
                  className={`previewStopTab${idx === activeIndex ? ' previewStopTabActive' : ''}`}
                  onClick={() => setActiveIndex(idx)}
                >
                  <span>{idx + 1}.</span>
                  <span style={{ maxWidth: 110, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
                    {candidate.name}
                  </span>
                </button>
              ))}
            </div>
          )}

          {/* Compact mobile preview card */}
          <div className="previewPhoneFrame">
            {/* Brand + stop counter */}
            <div className="previewBrandBar">
              <div className="previewBrandLeft">
                {logoSrc && (
                  <img
                    src={logoSrc}
                    alt={brandLabel ? `${brandLabel} logo` : 'Brand logo'}
                    className="previewBrandLogo"
                  />
                )}
                {brandLabel && (
                  <span
                    className="sectionLabel"
                    style={{
                      marginBottom: 0,
                      color: brandVars ? 'var(--brand-primary)' : undefined,
                    }}
                  >
                    {brandLabel}
                  </span>
                )}
              </div>
              <span className="pill">
                Stop {activeIndex + 1} of {characters.length}
              </span>
            </div>

            {/* 1) Opening meeting card */}
            <div className="previewMeetingCard">
              <div className="previewAvatar" aria-hidden="true">
                {CHARACTER_GLYPHS[stop.characterType]}
              </div>
              <div style={{ minWidth: 0, flex: 1 }}>
                <span className="sectionLabel" style={{ marginBottom: 2, display: 'block' }}>
                  {isFirst ? 'Opening Meeting' : 'Stop Target'}
                </span>
                <div className="previewMeetingTitle">{stop.name || 'Untitled Location'}</div>
                {stop.subtitle && <div className="previewMeetingSubtitle">{stop.subtitle}</div>}
                <div className="previewBadgeRow">
                  <span className="pill" style={{ display: 'inline-flex', alignItems: 'center', gap: 4 }}>
                    <MapPin size={11} />
                    {stop.radiusMeters}m zone
                  </span>
                  {assetName && (
                    <span className="pill" style={{ display: 'inline-flex', alignItems: 'center', gap: 4 }}>
                      <Sparkles size={11} />
                      {assetName}
                    </span>
                  )}
                  {isTreasure && (
                    <span
                      className="pill"
                      style={{
                        display: 'inline-flex',
                        alignItems: 'center',
                        gap: 4,
                        borderColor: 'var(--amber)',
                        color: 'var(--amber-light)',
                      }}
                    >
                      <Gift size={11} />
                      Treasure finale
                    </span>
                  )}
                </div>
              </div>
            </div>

            {/* 2) Clue block */}
            <div className="loreCard" style={{ margin: 0, padding: '10px 12px' }}>
              <span className="sectionLabel" style={{ marginBottom: 4 }}>
                Clue — leads to this location
              </span>
              <p style={{ fontSize: 13.5, lineHeight: 1.5, color: 'var(--text)' }}>
                {stop.hint?.trim() || 'No clue written yet.'}
              </p>
            </div>

            {/* 3) Key chip */}
            <div className="keyBar keyBarTight" style={{ margin: 0 }}>
              <span className="keyBarGlyph" aria-hidden="true">
                <KeyRound size={16} />
              </span>
              <div className="keyBarBody">
                <span className="keyBarLabel">{keyLabel}</span>
                <span className="keyBarValue mono">{stop.key?.trim() || 'AUTO-GEN'}</span>
              </div>
              <span className="keyChip mono">{stop.key?.trim() || 'AUTO'}</span>
            </div>

            {/* 4) Quiz layout */}
            <div style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
              <div
                style={{
                  display: 'flex',
                  alignItems: 'center',
                  justifyContent: 'space-between',
                  gap: 8,
                }}
              >
                <span
                  className="sectionLabel"
                  style={{ marginBottom: 0, display: 'inline-flex', alignItems: 'center', gap: 5 }}
                >
                  <ListChecks size={12} />
                  Quiz Gate ({stop.questions?.length ?? 0})
                </span>
                {(stop.questions?.length ?? 0) > 0 && (
                  <button
                    type="button"
                    className="btnGhost"
                    style={{ padding: '4px 9px', fontSize: 11.5 }}
                    onClick={() => setShowAnswers((prev) => !prev)}
                  >
                    {showAnswers ? <EyeOff size={12} /> : <Eye size={12} />}
                    {showAnswers ? 'Hide answers' : 'Show answers'}
                  </button>
                )}
              </div>

              {!stop.questions || stop.questions.length === 0 ? (
                <div className="previewQuizCard">
                  <p className="cardSubtitle" style={{ margin: 0, fontSize: 12.5 }}>
                    No questions on this stop — entering the key immediately unlocks the reveal.
                  </p>
                </div>
              ) : (
                stop.questions.map((question, qIndex) => (
                  <div key={question.id} className="previewQuizCard">
                    <span className="fieldHelp" style={{ margin: 0 }}>
                      Question {qIndex + 1} ·{' '}
                      {question.type === 'mcq' ? 'Multiple choice' : 'Short answer'}
                    </span>
                    <div className="previewQuizPrompt">{question.prompt}</div>

                    {question.type === 'mcq' ? (
                      <div style={{ display: 'flex', flexDirection: 'column', gap: 6 }}>
                        {(question.options ?? []).map((option) => {
                          const isSelected = selectedOptions[question.id] === option.id;
                          const highlightCorrect = showAnswers && option.isCorrect;
                          return (
                            <button
                              key={option.id}
                              type="button"
                              className={`previewQuizOption${
                                highlightCorrect
                                  ? ' previewQuizOptionCorrect'
                                  : isSelected
                                    ? ' previewQuizOptionSelected'
                                    : ''
                              }`}
                              onClick={() =>
                                setSelectedOptions((prev) => ({
                                  ...prev,
                                  [question.id]: option.id,
                                }))
                              }
                            >
                              <span>{option.text}</span>
                              {highlightCorrect && (
                                <CheckCircle2 size={14} color="var(--green)" />
                              )}
                            </button>
                          );
                        })}
                      </div>
                    ) : (
                      <>
                        <input
                          className="input"
                          style={{ padding: '8px 10px', fontSize: 12.5 }}
                          placeholder="Type your answer…"
                          value={draftAnswers[question.id] ?? ''}
                          onChange={(e) =>
                            setDraftAnswers((prev) => ({
                              ...prev,
                              [question.id]: e.target.value,
                            }))
                          }
                        />
                        {showAnswers && (
                          <p className="fieldHelp" style={{ margin: 0, color: 'var(--green)' }}>
                            Accepted: {(question.answers ?? []).join(', ') || '—'}
                          </p>
                        )}
                      </>
                    )}
                  </div>
                ))
              )}
            </div>

            {isTreasure && endAnnouncement?.trim() && (
              <div
                className="loreCard"
                style={{
                  margin: 0,
                  padding: '10px 12px',
                  borderColor: 'rgba(245, 158, 11, 0.45)',
                }}
              >
                <span className="sectionLabel" style={{ marginBottom: 4, color: 'var(--amber-light)' }}>
                  End-of-Hunt Announcement
                </span>
                <p style={{ fontSize: 12.5, lineHeight: 1.45, color: 'var(--text)' }}>
                  {endAnnouncement.trim()}
                </p>
              </div>
            )}
          </div>

          {/* Prev / Next stop navigation */}
          <div className="previewFooterNav">
            <button
              type="button"
              className="btnGhost"
              disabled={activeIndex === 0}
              onClick={() => setActiveIndex((idx) => Math.max(0, idx - 1))}
            >
              <ChevronLeft size={15} />
              Previous
            </button>
            <button
              type="button"
              className="btnGhost"
              disabled={activeIndex >= characters.length - 1}
              onClick={() =>
                setActiveIndex((idx) => Math.min(characters.length - 1, idx + 1))
              }
            >
              Next
              <ChevronRight size={15} />
            </button>
            <button type="button" className="btnPrimary" onClick={onClose}>
              Done
            </button>
          </div>
        </div>
      )}
    </Modal>
  );
}
