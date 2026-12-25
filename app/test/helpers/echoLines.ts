import { echoConfidence, type EchoCheck, type Seg } from '../../src/main/asr/echo'

/** the mic's lines that are left once the copies of theirs are out */
export const dropEcho = <T extends Seg>(me: T[], them: Seg[], o?: EchoCheck): T[] => me.filter((m) => !echoConfidence(m, them, o))
/** the ids of the mic's lines that are copies, in a whole transcript */
export const echoIds = <T extends Seg & { id: number; track: 'me' | 'them' }>(segs: T[], o?: EchoCheck): number[] => {
  const them = segs.filter((s) => s.track === 'them')
  return segs.filter((s) => s.track === 'me' && echoConfidence(s, them, o)).map((s) => s.id)
}
