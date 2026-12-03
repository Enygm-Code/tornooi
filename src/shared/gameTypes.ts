// Game Type catalogue shared by the API and the UI: rule kinds, typed settings,
// the 14 templates, labels and player instructions (EN + NL).

export const RULE_KINDS = [
  'one_ball',
  'one_minute',
  'start_multiball',
  'start_mission',
  'duo_blindfolded',
  'duo_one_ball_each',
  'duo_one_flipper_each',
  'duo_switch',
  'limited_flips',
  'one_handed',
  'rush_to_target',
  'dead_flipper',
  'closest_to_target',
  'lowest_score',
  'custom',
] as const
export type RuleKind = (typeof RULE_KINDS)[number]

export const PLAY_TYPES = ['single', 'duo'] as const
export const TABLE_SETUPS = ['one_player', 'two_player', 'four_player'] as const
export const MEASUREMENTS = ['score', 'time'] as const
export const WINNING_METHODS = ['highest', 'lowest', 'closest'] as const
export const EXTRA_BALL_RULES = ['play', 'dont_play', 'just_plunge'] as const
export type PlayType = (typeof PLAY_TYPES)[number]
export type TableSetup = (typeof TABLE_SETUPS)[number]
export type Measurement = (typeof MEASUREMENTS)[number]
export type WinningMethod = (typeof WINNING_METHODS)[number]
export type ExtraBallRule = (typeof EXTRA_BALL_RULES)[number]

export type Lang = 'en' | 'nl'
export type Bilingual = { readonly en: string; readonly nl: string }

export type SettingRule =
  | { readonly type: 'integer'; readonly min: number; readonly max: number; readonly label: Bilingual }
  | { readonly type: 'time'; readonly min: number; readonly max: number; readonly label: Bilingual }
  | { readonly type: 'boolean'; readonly label: Bilingual }
  | {
      readonly type: 'enum'
      readonly values: readonly string[]
      readonly valueLabels: Readonly<Record<string, Bilingual>>
      readonly label: Bilingual
    }
  | {
      readonly type: 'text'
      readonly maxLength: number
      readonly label: Bilingual
      /** Text that must be filled in on the round (not on the type). */
      readonly requiredOnRound?: boolean
    }

const TIME_LIMIT: SettingRule = {
  type: 'time',
  min: 1000,
  max: 900000,
  label: { en: 'Time limit (successful times are capped)', nl: 'Tijdslimiet (geslaagde tijden worden afgetopt)' },
}
const FAILURE_TIME: SettingRule = {
  type: 'time',
  min: 1000,
  max: 900000,
  label: { en: 'Time for "Not achieved"', nl: 'Tijd bij "Niet gehaald"' },
}

export const SETTING_RULES: Readonly<Record<RuleKind, Readonly<Record<string, SettingRule>>>> = {
  one_ball: {},
  one_minute: {
    duration_seconds: {
      type: 'integer',
      min: 10,
      max: 600,
      label: { en: 'Play duration (seconds)', nl: 'Speelduur (seconden)' },
    },
  },
  start_multiball: {
    max_time_ms: TIME_LIMIT,
    failure_time_ms: FAILURE_TIME,
    multiball_name: {
      type: 'text',
      maxLength: 120,
      requiredOnRound: true,
      label: { en: 'Multiball', nl: 'Multiball' },
    },
  },
  start_mission: {
    max_time_ms: TIME_LIMIT,
    failure_time_ms: FAILURE_TIME,
    mission_name: {
      type: 'text',
      maxLength: 120,
      requiredOnRound: true,
      label: { en: 'Required mission', nl: 'Vereiste missie' },
    },
  },
  duo_blindfolded: {
    blindfold_requirement: {
      type: 'enum',
      values: ['each_player_one_complete_ball'],
      valueLabels: {
        each_player_one_complete_ball: {
          en: 'Each player plays at least one complete ball blindfolded',
          nl: 'Elke speler speelt minstens één volledige bal geblinddoekt',
        },
      },
      label: { en: 'Blindfold rule', nl: 'Blinddoekregel' },
    },
  },
  duo_one_ball_each: {},
  duo_one_flipper_each: {
    left_right_assignment: {
      type: 'enum',
      values: ['one_each'],
      valueLabels: {
        one_each: { en: 'One teammate left, the other right', nl: 'Eén teamgenoot links, de andere rechts' },
      },
      label: { en: 'Flipper assignment', nl: 'Flipperverdeling' },
    },
    switch_allowed: {
      type: 'boolean',
      label: { en: 'Switching sides allowed', nl: 'Wisselen van kant toegestaan' },
    },
  },
  duo_switch: {
    switch_interval_seconds: {
      type: 'integer',
      min: 10,
      max: 50,
      label: { en: 'Switch interval (seconds)', nl: 'Wisselinterval (seconden)' },
    },
  },
  limited_flips: {
    default_flip_limit: {
      type: 'integer',
      min: 1,
      max: 9999,
      label: { en: 'Flip limit', nl: 'Flip-limiet' },
    },
  },
  one_handed: {
    hand_rule: {
      type: 'enum',
      values: ['one_hand_entire_game'],
      valueLabels: {
        one_hand_entire_game: { en: 'One hand for the entire game', nl: 'Eén hand voor het hele spel' },
      },
      label: { en: 'Hand rule', nl: 'Handregel' },
    },
  },
  rush_to_target: {
    max_time_ms: TIME_LIMIT,
    failure_time_ms: FAILURE_TIME,
    timer_stop_rule: {
      type: 'enum',
      values: ['table_total_score_display'],
      valueLabels: {
        table_total_score_display: {
          en: 'Stop only when the Table total-score display shows the target (not a score pop-up)',
          nl: 'Stop pas wanneer de totaalscore op de kast de doelscore toont (geen score-pop-up)',
        },
      },
      label: { en: 'Timer stop rule', nl: 'Wanneer de timer stoppen' },
    },
  },
  dead_flipper: {
    one_flipper_per_ball: {
      type: 'boolean',
      label: { en: 'One flipper per ball', nl: 'Eén flipper per bal' },
    },
    side_switch_each_ball_allowed: {
      type: 'boolean',
      label: { en: 'Other side allowed on the next ball', nl: 'Andere kant toegestaan bij de volgende bal' },
    },
    two_hand_nudging_allowed: {
      type: 'boolean',
      label: { en: 'Nudging with both hands allowed', nl: 'Nudgen met beide handen toegestaan' },
    },
  },
  closest_to_target: {
    distance_rule: {
      type: 'enum',
      values: ['absolute_difference'],
      valueLabels: {
        absolute_difference: { en: 'Absolute difference to the target', nl: 'Absoluut verschil met de doelscore' },
      },
      label: { en: 'Distance rule', nl: 'Afstandsregel' },
    },
  },
  lowest_score: {},
  custom: {
    max_time_ms: { ...TIME_LIMIT },
    instructions: {
      type: 'text',
      maxLength: 500,
      label: { en: 'Instructions', nl: 'Instructies' },
    },
  },
}

export const DEFAULT_SETTINGS: Readonly<Record<RuleKind, Readonly<Record<string, unknown>>>> = {
  one_ball: {},
  one_minute: { duration_seconds: 60 },
  start_multiball: { max_time_ms: 900000, failure_time_ms: 900000 },
  start_mission: { max_time_ms: 900000, failure_time_ms: 900000 },
  duo_blindfolded: { blindfold_requirement: 'each_player_one_complete_ball' },
  duo_one_ball_each: {},
  duo_one_flipper_each: { left_right_assignment: 'one_each', switch_allowed: true },
  duo_switch: { switch_interval_seconds: 10 },
  limited_flips: { default_flip_limit: 20 },
  one_handed: { hand_rule: 'one_hand_entire_game' },
  rush_to_target: {
    max_time_ms: 900000,
    failure_time_ms: 900000,
    timer_stop_rule: 'table_total_score_display',
  },
  dead_flipper: {
    one_flipper_per_ball: true,
    side_switch_each_ball_allowed: true,
    two_hand_nudging_allowed: true,
  },
  closest_to_target: { distance_rule: 'absolute_difference' },
  lowest_score: {},
  custom: {},
}

export interface GameTypeTemplate {
  readonly name: string
  readonly ruleKind: RuleKind
  readonly playType: PlayType
  readonly tableGameSetup: TableSetup
  readonly measurement: Measurement
  readonly winningMethod: WinningMethod
  readonly extraBallDefault: ExtraBallRule
  readonly shortDescription: string
  readonly shortDescriptionNl: string
}

export const TEMPLATES: readonly GameTypeTemplate[] = [
  {
    name: 'One ball', ruleKind: 'one_ball', playType: 'single', tableGameSetup: 'four_player',
    measurement: 'score', winningMethod: 'highest', extraBallDefault: 'just_plunge',
    shortDescription: 'Four players share one game; each plays a single ball for the highest score.',
    shortDescriptionNl: 'Vier spelers delen één spel; elk speelt één bal voor de hoogste score.',
  },
  {
    name: 'One minute', ruleKind: 'one_minute', playType: 'single', tableGameSetup: 'one_player',
    measurement: 'score', winningMethod: 'highest', extraBallDefault: 'play',
    shortDescription: 'Score as much as you can in exactly one minute on your own game.',
    shortDescriptionNl: 'Scoor zoveel mogelijk in precies één minuut op je eigen spel.',
  },
  {
    name: 'Start multiball', ruleKind: 'start_multiball', playType: 'single', tableGameSetup: 'one_player',
    measurement: 'time', winningMethod: 'lowest', extraBallDefault: 'play',
    shortDescription: 'Start the named multiball as fast as possible.',
    shortDescriptionNl: 'Start de opgegeven multiball zo snel mogelijk.',
  },
  {
    name: 'Start mission', ruleKind: 'start_mission', playType: 'single', tableGameSetup: 'one_player',
    measurement: 'time', winningMethod: 'lowest', extraBallDefault: 'play',
    shortDescription: 'Start the named mission as fast as possible.',
    shortDescriptionNl: 'Start de opgegeven missie zo snel mogelijk.',
  },
  {
    name: 'Duo - Blindfolded', ruleKind: 'duo_blindfolded', playType: 'duo', tableGameSetup: 'two_player',
    measurement: 'score', winningMethod: 'highest', extraBallDefault: 'play',
    shortDescription: 'A team game where each teammate plays at least one ball blindfolded.',
    shortDescriptionNl: 'Een teamspel waarbij elke teamgenoot minstens één bal geblinddoekt speelt.',
  },
  {
    name: 'Duo - One ball each', ruleKind: 'duo_one_ball_each', playType: 'duo', tableGameSetup: 'two_player',
    measurement: 'score', winningMethod: 'highest', extraBallDefault: 'play',
    shortDescription: 'One shared team game; each teammate plays one ball.',
    shortDescriptionNl: 'Eén gedeeld teamspel; elke teamgenoot speelt één bal.',
  },
  {
    name: 'Duo - One flipper each', ruleKind: 'duo_one_flipper_each', playType: 'duo', tableGameSetup: 'two_player',
    measurement: 'score', winningMethod: 'highest', extraBallDefault: 'play',
    shortDescription: 'One teammate controls the left flipper, the other the right.',
    shortDescriptionNl: 'De ene teamgenoot bedient de linkerflipper, de andere de rechter.',
  },
  {
    name: 'Duo - Switch!', ruleKind: 'duo_switch', playType: 'duo', tableGameSetup: 'two_player',
    measurement: 'score', winningMethod: 'highest', extraBallDefault: 'play',
    shortDescription: 'A shared team game; switch places at every timer alert.',
    shortDescriptionNl: 'Een gedeeld teamspel; wissel van plaats bij elk signaal van de timer.',
  },
  {
    name: 'Limited flips', ruleKind: 'limited_flips', playType: 'single', tableGameSetup: 'four_player',
    measurement: 'score', winningMethod: 'highest', extraBallDefault: 'play',
    shortDescription: 'Four players share one game with a limited number of flips each.',
    shortDescriptionNl: 'Vier spelers delen één spel met een beperkt aantal flips per speler.',
  },
  {
    name: 'One-handed', ruleKind: 'one_handed', playType: 'single', tableGameSetup: 'four_player',
    measurement: 'score', winningMethod: 'highest', extraBallDefault: 'play',
    shortDescription: 'A shared four-player game played with one hand only.',
    shortDescriptionNl: 'Een gedeeld spel voor vier spelers, met maar één hand gespeeld.',
  },
  {
    name: 'Rush to target score', ruleKind: 'rush_to_target', playType: 'single', tableGameSetup: 'one_player',
    measurement: 'time', winningMethod: 'lowest', extraBallDefault: 'play',
    shortDescription: 'Reach the target score as fast as possible.',
    shortDescriptionNl: 'Haal de doelscore zo snel mogelijk.',
  },
  {
    name: 'Dead flipper', ruleKind: 'dead_flipper', playType: 'single', tableGameSetup: 'four_player',
    measurement: 'score', winningMethod: 'highest', extraBallDefault: 'play',
    shortDescription: 'A shared game where you may use only one flipper per ball.',
    shortDescriptionNl: 'Een gedeeld spel waarin je maar één flipper per bal mag gebruiken.',
  },
  {
    name: 'Closest to target score', ruleKind: 'closest_to_target', playType: 'single', tableGameSetup: 'four_player',
    measurement: 'score', winningMethod: 'closest', extraBallDefault: 'play',
    shortDescription: 'Finish as close to the target score as possible.',
    shortDescriptionNl: 'Eindig zo dicht mogelijk bij de doelscore.',
  },
  {
    name: 'Lowest score', ruleKind: 'lowest_score', playType: 'single', tableGameSetup: 'four_player',
    measurement: 'score', winningMethod: 'lowest', extraBallDefault: 'play',
    shortDescription: 'A shared game where the lowest score wins.',
    shortDescriptionNl: 'Een gedeeld spel waarin de laagste score wint.',
  },
]

export function templateFor(kind: RuleKind): GameTypeTemplate | undefined {
  return TEMPLATES.find((template) => template.ruleKind === kind)
}

export const RULE_KIND_LABELS: Readonly<Record<RuleKind, string>> = {
  one_ball: 'One ball',
  one_minute: 'One minute',
  start_multiball: 'Start multiball',
  start_mission: 'Start mission',
  duo_blindfolded: 'Duo - Blindfolded',
  duo_one_ball_each: 'Duo - One ball each',
  duo_one_flipper_each: 'Duo - One flipper each',
  duo_switch: 'Duo - Switch!',
  limited_flips: 'Limited flips',
  one_handed: 'One-handed',
  rush_to_target: 'Rush to target score',
  dead_flipper: 'Dead flipper',
  closest_to_target: 'Closest to target score',
  lowest_score: 'Lowest score',
  custom: 'Custom',
}

export const PLAY_TYPE_LABELS: Readonly<Record<PlayType, Bilingual>> = {
  single: { en: 'Single-play', nl: 'Single-play' },
  duo: { en: 'Duo', nl: 'Duo' },
}

export const SETUP_LABELS: Readonly<Record<TableSetup, Bilingual>> = {
  one_player: { en: '1-player game', nl: 'Spel voor 1 speler' },
  two_player: { en: '2-player game', nl: 'Spel voor 2 spelers' },
  four_player: { en: '4-player game', nl: 'Spel voor 4 spelers' },
}
export const SETUP_SHORT: Readonly<Record<TableSetup, string>> = {
  one_player: '1P',
  two_player: '2P',
  four_player: '4P',
}
export const SETUP_ICONS: Readonly<Record<TableSetup, string>> = {
  one_player: '👤',
  two_player: '👥',
  four_player: '👥👥',
}

export const MEASUREMENT_LABELS: Readonly<Record<Measurement, Bilingual>> = {
  score: { en: 'Score', nl: 'Score' },
  time: { en: 'Time', nl: 'Time' },
}

export const WINNING_METHOD_LABELS: Readonly<Record<WinningMethod, Bilingual>> = {
  highest: { en: 'Highest wins', nl: 'Hoogste wint' },
  lowest: { en: 'Lowest wins', nl: 'Laagste wint' },
  closest: { en: 'Closest to the target wins', nl: 'Dichtst bij de doelscore wint' },
}

export const EXTRA_BALL_LABELS: Readonly<Record<ExtraBallRule, { label: Bilingual; description: Bilingual }>> = {
  play: {
    label: { en: 'Play', nl: 'Spelen' },
    description: { en: 'Extra balls are played normally.', nl: 'Extra balls worden normaal gespeeld.' },
  },
  dont_play: {
    label: { en: "Don't play", nl: 'Niet spelen' },
    description: {
      en: 'When an extra ball is awarded, it is not played.',
      nl: 'Wanneer er een Extra ball wordt toegekend, wordt die niet gespeeld.',
    },
  },
  just_plunge: {
    label: { en: 'Just plunge', nl: 'Enkel afschieten' },
    description: {
      en: 'Extra balls are plunged without using the flippers.',
      nl: 'Extra balls worden afgeschoten zonder de flippers te gebruiken.',
    },
  },
}

const HOW_TO_PLAY: Readonly<Record<RuleKind, { readonly en: readonly string[]; readonly nl: readonly string[] }>> = {
  one_ball: {
    en: [
      'Four players share one 4-player game and play in turn.',
      'Each player plays their turn until it ends and gets an individual score.',
      "Extra balls follow the round's extra-ball setting.",
    ],
    nl: [
      'Vier spelers delen één spel voor 4 spelers en spelen om beurten.',
      'Elke speler speelt zijn beurt tot die afloopt en krijgt een eigen score.',
      'Extra balls volgen de Extra ball-instelling van de ronde.',
    ],
  },
  one_minute: {
    en: [
      'Each player has a separate 1-player game.',
      'Play for exactly the configured time (default 60 s).',
      'If a ball drains early, continue with the remaining time using the ball-start controls.',
      'When time is up, release the flippers immediately and stop playing.',
      'Let the ball drain naturally; if Ball Save returns a ball, let it drain without playing.',
      'Record the final score once the ball has ended and the bonus count is complete.',
    ],
    nl: [
      'Elke speler heeft een eigen spel voor 1 speler.',
      'Speel precies de ingestelde tijd (standaard 60 s).',
      'Valt een bal vroeg weg, speel dan verder met de resterende tijd via de knoppen om een bal te starten.',
      'Is de tijd om, laat dan meteen de flippers los en stop met spelen.',
      'Laat de bal vanzelf wegvallen; geeft Ball Save een bal terug, laat die dan wegvallen zonder te spelen.',
      'Noteer de eindscore zodra de bal gedaan is en de bonustelling voorbij is.',
    ],
  },
  start_multiball: {
    en: [
      'Start the specified multiball as quickly as possible on your own 1-player game.',
      'The multiball is named in the round settings or notes.',
      'The time is recorded at the start of the multiball.',
      'Failure = 15:00; successful times are capped at 15:00.',
    ],
    nl: [
      'Start de opgegeven Multiball zo snel mogelijk op je eigen spel voor 1 speler.',
      'De Multiball staat in de instellingen of de notities van de ronde.',
      'De tijd wordt genoteerd bij de start van de Multiball.',
      'Niet gehaald = 15:00; geslaagde tijden worden afgetopt op 15:00.',
    ],
  },
  start_mission: {
    en: [
      'Start the specified mission as quickly as possible on your own 1-player game.',
      'Completing the mission is not required.',
      'The mission is named in the round settings or notes.',
      'The time is recorded at the start of the mission.',
      'Failure = 15:00; successful times are capped at 15:00.',
    ],
    nl: [
      'Start de opgegeven missie zo snel mogelijk op je eigen spel voor 1 speler.',
      'Je hoeft de missie niet af te werken.',
      'De missie staat in de instellingen of de notities van de ronde.',
      'De tijd wordt genoteerd bij de start van de missie.',
      'Niet gehaald = 15:00; geslaagde tijden worden afgetopt op 15:00.',
    ],
  },
  duo_blindfolded: {
    en: [
      'Teammates cooperate on one shared 2-player game score.',
      'Each teammate must play at least one complete ball blindfolded.',
      'The team decides how to divide the normal and extra balls.',
      'If either teammate has not completed a blindfolded ball, the team is ranked last: record a score of 0.',
      'Both players get the same points.',
    ],
    nl: [
      'De teamgenoten spelen samen voor één gedeelde score op een spel voor 2 spelers.',
      'Elke teamgenoot moet minstens één volledige bal geblinddoekt spelen.',
      'Het team beslist zelf hoe de normale ballen en Extra balls verdeeld worden.',
      'Heeft een van beiden geen volledige bal geblinddoekt gespeeld, dan eindigt het team laatst: noteer een score van 0.',
      'Beide spelers krijgen dezelfde punten.',
    ],
  },
  duo_one_ball_each: {
    en: [
      'One shared cooperative game and one team score.',
      'Each teammate plays one normal ball; the third normal ball is not played.',
      'Extra balls earned during the first two balls may be played.',
    ],
    nl: [
      'Eén gedeeld spel en één teamscore.',
      'Elke teamgenoot speelt één normale bal; de derde normale bal wordt niet gespeeld.',
      'Extra balls die tijdens de eerste twee ballen verdiend worden, mogen gespeeld worden.',
    ],
  },
  duo_one_flipper_each: {
    en: [
      'One teammate controls only the left flipper, the other only the right.',
      'They may switch sides at any time.',
    ],
    nl: [
      'De ene teamgenoot bedient enkel de linkerflipper, de andere enkel de rechter.',
      'Ze mogen op elk moment van kant wisselen.',
    ],
  },
  duo_switch: {
    en: [
      'A shared cooperative game.',
      'Teammates switch places at every alert of the timer (the "Show timer" button).',
      'The timer restarts automatically.',
    ],
    nl: [
      'Een gedeeld spel waarin je samenwerkt.',
      'De teamgenoten wisselen van plaats bij elk signaal van de timer (de knop "Toon timer").',
      'De timer start automatisch opnieuw.',
    ],
  },
  limited_flips: {
    en: [
      'Four players share one 4-player game.',
      'Each player may only use the configured number of flips.',
    ],
    nl: [
      'Vier spelers delen één spel voor 4 spelers.',
      'Elke speler mag maar het ingestelde aantal flips gebruiken.',
    ],
  },
  one_handed: {
    en: ['A shared 4-player game played with one hand only, extra balls included.'],
    nl: ['Een gedeeld spel voor 4 spelers dat je met maar één hand speelt, Extra balls inbegrepen.'],
  },
  rush_to_target: {
    en: [
      'Each player has their own 1-player game.',
      'Reach the target score as fast as possible.',
      "Stop the timer only when the Table's total-score display shows the target, not on a score pop-up.",
      'Failure = 15:00; times are capped at 15:00.',
    ],
    nl: [
      'Elke speler heeft een eigen spel voor 1 speler.',
      'Haal de doelscore zo snel mogelijk.',
      'Stop de timer pas wanneer de totaalscore op de kast de doelscore toont, niet bij een score-pop-up.',
      'Niet gehaald = 15:00; tijden worden afgetopt op 15:00.',
    ],
  },
  dead_flipper: {
    en: [
      'A shared 4-player game.',
      'Use only one flipper per ball (left or right); you may choose the other side on the next ball.',
      'Nudging with both hands is allowed, and extra balls follow the same rule.',
    ],
    nl: [
      'Een gedeeld spel voor 4 spelers.',
      'Gebruik maar één flipper per bal (links of rechts); bij de volgende bal mag je de andere kant kiezen.',
      'Nudgen met beide handen mag, en Extra balls volgen dezelfde regel.',
    ],
  },
  closest_to_target: {
    en: [
      'A shared 4-player game.',
      'The final score is compared to the target by absolute difference.',
      'The lowest difference wins and equal differences tie.',
    ],
    nl: [
      'Een gedeeld spel voor 4 spelers.',
      'De eindscore wordt vergeleken met de doelscore via het absolute verschil.',
      'Het kleinste verschil wint; een gelijk verschil is een gedeelde plaats.',
    ],
  },
  lowest_score: {
    en: ['Four players share one game, the lowest score wins, and extra balls are played.'],
    nl: ['Vier spelers delen één spel, de laagste score wint en Extra balls worden gespeeld.'],
  },
  custom: { en: [], nl: [] },
}

export function howToPlay(kind: string, lang: Lang): readonly string[] {
  const entry = HOW_TO_PLAY[kind as RuleKind]
  return entry ? entry[lang] : []
}

export function isRuleKind(value: unknown): value is RuleKind {
  return typeof value === 'string' && (RULE_KINDS as readonly string[]).includes(value)
}

/** Rule kinds that show a timer on the player pages. */
export type TimerKind = 'switch' | 'countdown' | 'stopwatch'
export function timerKindFor(kind: string): TimerKind | null {
  if (kind === 'duo_switch') return 'switch'
  if (kind === 'one_minute') return 'countdown'
  if (kind === 'rush_to_target' || kind === 'start_mission' || kind === 'start_multiball') return 'stopwatch'
  return null
}

/** A target score is required for rush_to_target, closest_to_target or a "closest" winning method. */
export function targetRequired(kind: string, winningMethod: string): boolean {
  return kind === 'rush_to_target' || kind === 'closest_to_target' || winningMethod === 'closest'
}

export type SettingsValidation = { settings: Record<string, unknown> } | { error: string }

/**
 * Validates typed settings. Unknown keys are rejected and values are type- and
 * range-checked. With requireAll, every non-text field must be present
 * (Game Type defaults for non-custom kinds).
 */
export function validateSettings(
  value: unknown,
  kind: RuleKind,
  requireAll: boolean,
): SettingsValidation {
  if (typeof value !== 'object' || value === null || Array.isArray(value)) {
    return { error: 'Settings must be an object.' }
  }
  const rules = SETTING_RULES[kind]
  const input = value as Record<string, unknown>
  const output: Record<string, unknown> = {}
  for (const key of Object.keys(input)) {
    if (!Object.hasOwn(rules, key)) return { error: `Unknown setting: ${key}.` }
  }
  for (const [key, rule] of Object.entries(rules)) {
    if (!Object.hasOwn(input, key) || input[key] === undefined) {
      if (requireAll && kind !== 'custom' && rule.type !== 'text') {
        return { error: `${rule.label.en} is required.` }
      }
      continue
    }
    const current = input[key]
    switch (rule.type) {
      case 'integer':
        if (typeof current !== 'number' || !Number.isSafeInteger(current) || current < rule.min || current > rule.max) {
          return { error: `${rule.label.en} must be a whole number from ${rule.min} to ${rule.max}.` }
        }
        break
      case 'time':
        if (
          typeof current !== 'number' ||
          !Number.isSafeInteger(current) ||
          current < rule.min ||
          current > rule.max ||
          current % 1000 !== 0
        ) {
          return { error: `${rule.label.en} must be whole seconds from 0:01 to 15:00.` }
        }
        break
      case 'boolean':
        if (typeof current !== 'boolean') return { error: `${rule.label.en} must be yes or no.` }
        break
      case 'enum':
        if (typeof current !== 'string' || !rule.values.includes(current)) {
          return { error: `${rule.label.en} has an unsupported value.` }
        }
        break
      case 'text': {
        if (typeof current !== 'string') return { error: `${rule.label.en} must be text.` }
        const text = current.trim()
        if (text.length > rule.maxLength) {
          return { error: `${rule.label.en} must be at most ${rule.maxLength} characters.` }
        }
        if (text.length === 0) continue
        output[key] = text
        continue
      }
    }
    output[key] = current
  }
  return { settings: output }
}

/** Text settings that must be filled in on the round itself. */
export function requiredRoundTextSettings(kind: string): string[] {
  if (!isRuleKind(kind)) return []
  return Object.entries(SETTING_RULES[kind])
    .filter(([, rule]) => rule.type === 'text' && rule.requiredOnRound)
    .map(([key]) => key)
}

/**
 * Only real overrides are stored on a round, plus values that are required on the round.
 */
export function roundOverrides(
  kind: string,
  typeDefaults: Readonly<Record<string, unknown>>,
  effective: Readonly<Record<string, unknown>>,
): Record<string, unknown> {
  const required = new Set(requiredRoundTextSettings(kind))
  const overrides: Record<string, unknown> = {}
  for (const [key, value] of Object.entries(effective)) {
    if (value === undefined || value === '') continue
    if (required.has(key) || typeDefaults[key] !== value) overrides[key] = value
  }
  return overrides
}

/** Formats a setting value for display ("m:ss" for time, Yes/No for booleans). */
export function formatSettingValue(rule: SettingRule, value: unknown, lang: Lang): string {
  if (value === undefined || value === null || value === '') return '—'
  switch (rule.type) {
    case 'time': {
      const total = Math.floor(Number(value) / 1000)
      return `${Math.floor(total / 60)}:${String(total % 60).padStart(2, '0')}`
    }
    case 'boolean':
      return value ? (lang === 'nl' ? 'Ja' : 'Yes') : lang === 'nl' ? 'Nee' : 'No'
    case 'enum':
      return rule.valueLabels[String(value)]?.[lang] ?? String(value)
    case 'integer':
      return new Intl.NumberFormat('de-DE').format(Number(value))
    default:
      return String(value)
  }
}
