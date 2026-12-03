// Player-page texts for the "comments" area. Every English key needs a Dutch translation.
import type { Dict } from './types'

export const comments: Dict = {
  en: {
    'comments.intro': 'Comments are anonymous. The 5 most recent ones also scroll along the bottom of the TV screen.',
    'comments.off': 'Comments are switched off by the admin.',
    'comments.label': 'Your comment',
    'comments.placeholder': 'Write something nice…',
    'comments.left': '{n} characters left',
    'comments.post': 'Post',
    'comments.postWait': 'Post ({n})',
    'comments.posted': 'Comment posted',
    'comments.empty': 'No comments yet. Be the first!',
  },
  nl: {
    'comments.intro': 'Reacties zijn anoniem. De 5 nieuwste lopen ook onderaan over het tv-scherm.',
    'comments.off': 'Reacties zijn uitgezet door de admin.',
    'comments.label': 'Jouw reactie',
    'comments.placeholder': 'Schrijf iets leuks…',
    'comments.left': 'Nog {n} tekens',
    'comments.post': 'Plaatsen',
    'comments.postWait': 'Plaatsen ({n})',
    'comments.posted': 'Reactie geplaatst',
    'comments.empty': 'Nog geen reacties. Wees de eerste!',
  },
}
