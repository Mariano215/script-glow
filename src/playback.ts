export interface RatePreferences { rate: number; mode: 'full' | 'practice'; role: string }

// In practice mode the actor's own line is a baked silence. Playing the file faster
// would shorten the space they have to speak in, so that span always runs at 1x.
// Full cast reads their line aloud, so there it follows the chosen speed like any other line.
export const cueRate = (preferences: RatePreferences, cueCharacter: string | undefined): number =>
  preferences.mode === 'practice' && !!cueCharacter && cueCharacter === preferences.role ? 1 : preferences.rate;
