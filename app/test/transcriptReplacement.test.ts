import {expect,it} from 'vitest'
import {transcriptReplacement,previousSpeaker} from '../src/shared/transcriptReplacement'
import {uploadDayAllowed} from '../src/shared/audioUpload'
const line=(startMs:number,endMs:number,text:string,speaker:string|null='Alex')=>({meetingId:'sample',track:'them' as const,startMs,endMs,text,speaker})
it('dims the original, then writes the staged prefix over only the reached time range',()=>{
 const old=[line(0,100,'Old beginning'),line(100,200,'Old ending')],draft=[line(0,110,'New beginning')]
 expect(transcriptReplacement(old,[]).every(l=>l.previous)).toBe(true)
 expect(transcriptReplacement(old,draft).map(l=>l.text)).toEqual(['New beginning'])
 expect(transcriptReplacement(old,[line(0,80,'New beginning')]).map(l=>[l.text,!!l.previous])).toEqual([['New beginning',false],['Old ending',true]])
 expect(old[0].text).toBe('Old beginning')
})
it('keeps a previous speaker only across agreeing overlaps on that track',()=>{
 const old=[line(0,100,'One'),line(100,200,'Two','Jamie')]
 expect(previousSpeaker(old,'them',10,90)).toBe('Alex');expect(previousSpeaker(old,'them',50,150)).toBeNull();expect(previousSpeaker(old,'me',0,100)).toBeNull()
})
it('rejects future dates',()=>{
 const at=+new Date(2026,10,17,10,30)
 expect(uploadDayAllowed(+new Date(10000,0,1),at)).toBe(false);expect(uploadDayAllowed(at,at)).toBe(true);expect(uploadDayAllowed(+new Date(2026,10,18),at)).toBe(false)
})
