export type Lang = 'en' | 'nl'

/** A dictionary of one area: every key in `en` must also exist in `nl`. Use {name} placeholders. */
export interface Dict {
  readonly en: Readonly<Record<string, string>>
  readonly nl: Readonly<Record<string, string>>
}
