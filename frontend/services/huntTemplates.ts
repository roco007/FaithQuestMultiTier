import churchNodes from '../data/church_nodes.json';
import { parseHuntGameJson, type ImportedHunt } from './huntFile';
import type { HuntCharacter, HuntCharacterType, HuntQuestion } from '../types/hunt';

export interface HuntTemplateEntry {
  id: string;
  label: string;
  vertical: string;
  description: string;
  accentColor: string;
  /** Public JSON path when fetched from `/public/templates/*.json`. */
  jsonPath?: string;
}

export const STARTER_HUNT_TEMPLATES: readonly HuntTemplateEntry[] = [
  {
    id: 'city-heritage-walk',
    label: 'City Heritage Walk',
    vertical: 'Tourism & Culture',
    description: '4 stops · Historic landmarks, visitor desk finale',
    accentColor: '#d97706',
    jsonPath: '/templates/city-heritage-walk.json',
  },
  {
    id: 'corporate-team-offsite',
    label: 'Corporate Team Offsite',
    vertical: 'Teams & Events',
    description: '4 stops · Icebreakers, strategy prompts, terrace toast',
    accentColor: '#6366f1',
    jsonPath: '/templates/corporate-team-offsite.json',
  },
  {
    id: 'campus-orientation',
    label: 'Campus Orientation',
    vertical: 'Education',
    description: '4 stops · Key buildings, library & clubs onboarding',
    accentColor: '#0d9488',
    jsonPath: '/templates/campus-orientation.json',
  },
  {
    id: 'church-demo',
    label: 'Church Pilgrim Demo',
    vertical: 'Faith & Community',
    description: `${churchNodes.length} stops · Classic St. Francis demo route`,
    accentColor: '#38bdf8',
  },
];

const ARCHETYPES: readonly HuntCharacterType[] = [
  'guardian',
  'angel',
  'monk',
  'flame',
  'oracle',
];

interface RawChurchNode {
  id: string;
  title: string;
  subtitle: string;
  latitude: number;
  longitude: number;
  radiusMeters: number;
  clueHint: string;
  puzzle?: {
    type?: string;
    question?: string;
    options?: Array<{ id: string; text: string; isCorrect?: boolean }>;
    solutionWord?: string;
    hintPhrase?: string;
    qrExpectedValue?: string;
  };
}

/** Converts the existing `data/church_nodes.json` catalogue into a Creator Studio hunt. */
function buildChurchDemoTemplate(): ImportedHunt {
  const now = new Date().toISOString();
  const nodes = churchNodes as RawChurchNode[];

  const characters: HuntCharacter[] = nodes.map((node, index) => {
    const questions: HuntQuestion[] = [];
    if (node.puzzle?.type === 'mcq' && node.puzzle.question && Array.isArray(node.puzzle.options)) {
      questions.push({
        id: `q_church_${index + 1}`,
        type: 'mcq',
        prompt: node.puzzle.question,
        options: node.puzzle.options.map((opt) => ({
          id: opt.id,
          text: opt.text,
          isCorrect: opt.isCorrect === true,
        })),
      });
    } else if (node.puzzle?.type === 'unscramble' && node.puzzle.solutionWord) {
      questions.push({
        id: `q_church_${index + 1}`,
        type: 'text',
        prompt: node.puzzle.hintPhrase
          ? `Unscramble the sacred word — ${node.puzzle.hintPhrase}`
          : 'Enter the secret word for this landmark:',
        answers: [node.puzzle.solutionWord],
      });
    }

    const isLast = index === nodes.length - 1;
    return {
      id: `tpl_church_${index + 1}`,
      order: index + 1,
      name: node.title,
      subtitle: node.subtitle,
      latitude: node.latitude,
      longitude: node.longitude,
      altitudeMeters: 0,
      radiusMeters: node.radiusMeters,
      characterType: ARCHETYPES[index % ARCHETYPES.length],
      sponsorBannerId: null,
      hint: node.clueHint,
      key: `DEMO0${index + 1}`,
      ...(isLast ? { isTreasure: true } : {}),
      ...(questions.length > 0 ? { questions } : {}),
    };
  });

  return {
    title: 'FaithQuest Church Demo',
    description:
      'Classic sanctuary pilgrimage across six historic church stops. Update the map pins to match your own grounds.',
    creatorName: 'Youth Ministry',
    createdAt: now,
    updatedAt: now,
    endAnnouncement:
      'Congratulations, seeker! You have completed the sanctuary pilgrimage demo.',
    endCharacterAssetId: 'found-hidden-treasure',
    brandName: 'FaithQuest',
    logoUrl: null,
    primaryColor: '#38bdf8',
    hidePlatformWatermark: false,
    characters,
  };
}

/** Loads any starter template into Creator Studio editor state. */
export async function loadStarterTemplate(templateId: string): Promise<ImportedHunt> {
  const entry = STARTER_HUNT_TEMPLATES.find((candidate) => candidate.id === templateId);
  if (!entry) {
    throw new Error('Unknown starter template.');
  }
  if (!entry.jsonPath) {
    return buildChurchDemoTemplate();
  }
  const response = await fetch(entry.jsonPath, { cache: 'no-store' });
  if (!response.ok) {
    throw new Error(`Could not load the "${entry.label}" template.`);
  }
  return parseHuntGameJson(await response.text());
}
