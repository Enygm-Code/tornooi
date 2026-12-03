// Player-page texts for the "achievements" area. Achievement names are never translated;
// the Dutch "how to unlock" texts live in ACHIEVEMENT_DEFINITIONS (ruleNl).
import type { Dict } from './types'

export const achievements: Dict = {
  en: {
    'achievements.title': 'My achievements',
    'achievements.unlockedOf': '{n} of {total} unlocked',
    'achievements.rarity.common': 'Common',
    'achievements.rarity.uncommon': 'Uncommon',
    'achievements.rarity.rare': 'Rare',
    'achievements.rarity.veryRare': 'Very rare',
    'achievements.howTo': 'How to unlock',
    'achievements.unlockedAtRound': 'Unlocked at {time} in Round {n}',
    'achievements.unlockedAt': 'Unlocked at {time}',
    'achievements.notYet': 'Not unlocked yet',
    'achievements.holdersOne': '1 player has this',
    'achievements.holders': '{n} players have this',
    'achievements.toastOne': 'Achievement unlocked!',
    'achievements.toastMany': '{n} achievements unlocked!',
    'achievements.view': 'View',
  },
  nl: {
    'achievements.title': 'Mijn prestaties',
    'achievements.unlockedOf': '{n} van {total} behaald',
    'achievements.rarity.common': 'Gewoon',
    'achievements.rarity.uncommon': 'Ongewoon',
    'achievements.rarity.rare': 'Zeldzaam',
    'achievements.rarity.veryRare': 'Heel zeldzaam',
    'achievements.howTo': 'Hoe behaal je dit?',
    'achievements.unlockedAtRound': 'Behaald om {time} in ronde {n}',
    'achievements.unlockedAt': 'Behaald om {time}',
    'achievements.notYet': 'Nog niet behaald',
    'achievements.holdersOne': '1 speler heeft dit',
    'achievements.holders': '{n} spelers hebben dit',
    'achievements.toastOne': 'Prestatie behaald!',
    'achievements.toastMany': '{n} prestaties behaald!',
    'achievements.view': 'Bekijken',
  },
}
