// One style for common species names: title case ("Scaly-breasted Munia"), lowercase after a hyphen. The Worker applies
// it on every write, so the agent, the iPhone app and the owner's picker all store the same name.

/** Owner-chosen names by scientific name. They win over the model's name and the picker's text. */
const RENAMES: Record<string, string> = {
  'Lonchura punctulata': 'Scaly-breasted Munia',
  'Melanerpes carolinus': 'Red-bellied Woodpecker',
};

const MINOR_WORDS = new Set(['and', 'of', 'the']);

const capitalize = (word: string) => word.charAt(0).toUpperCase() + word.slice(1);

export function speciesName(scientific: string, common: string): string {
  if (Object.hasOwn(RENAMES, scientific)) return RENAMES[scientific];
  // Some species have no common name: the scientific name stays in its own style.
  if (common === scientific) return common;
  return common
    .trim()
    .split(/\s+/)
    .map((word, i) =>
      word
        .split('/')
        .map((alternative) =>
          alternative
            .split('-')
            .map((part, j) => {
              if (j > 0) return part.charAt(0).toLowerCase() + part.slice(1);
              return i > 0 && MINOR_WORDS.has(part) ? part : capitalize(part);
            })
            .join('-')
        )
        .join('/')
    )
    .join(' ');
}

/** The same entries (score and box stay) with their common names in the one style. */
export const namedSpecies = <T extends { common: string; scientific: string }>(list: T[]): T[] =>
  list.map((e) => ({ ...e, common: speciesName(e.scientific, e.common) }));
