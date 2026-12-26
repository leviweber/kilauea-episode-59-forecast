/** @param {string} text */
export function episodeStatus(text){
 const s=text.toLowerCase().replace(/\s+/g,' ')
 // Reject hypothetical / future / negated sentences. "when" only disqualifies a sentence if it comes before
 // "episode 59" (e.g. "when Episode 59 begins"); "Episode 59 began at 3:12 AM when fountains started" is factual.
 const hypothetical=/\b(if|forecast\w*|likely|not|may|might|could|would|will|expected|anticipated|possible|possibly|whether|should|unlikely|yet|once|unless|never|hasn’t|hasn't|haven’t|haven't|isn’t|isn't|won’t|won't|didn’t|didn't)\b/
 const lines=s.split(/[.!?;]+/).filter(l=>!hypothetical.test(l)&&!/\bwhen\b.*\bepisode 59\b/.test(l))
 const ended=lines.some(l=>/episode 59 (?:of [^,]{1,70}? )?(?:(?:lava )?(?:fountaining|fountains|activity|eruption) )?(?:has |had |is |was )?(ended|over|ceased|concluded|stopped|finished|paused)\b|(?:end|cessation) of episode 59\b/.test(l)
  || /episode 59 (?:began|started|has begun).{0,100}\b(?:has )?ended\b/.test(l))
 const onset=/(?:began|begun|started|underway|ongoing|in progress|commenced|resumed|occurring)\b/.source
 const began=lines.some(l=>new RegExp('episode 59 (?:of [^,]{1,70}? )?(?:(?:lava )?(?:fountaining|fountains|eruptive activity|activity|eruption) )?(?:has |have |is |are )?'+onset).test(l)
  ||/\bepisode 59\b/.test(l)&&/\b(?:lava )?fountain(?:ing|s) (?:has |have |is |are )?(?:began|begun|started|resumed|underway|occurring)\b/.test(l))
 const stopped=began&&lines.some(l=>/\b(?:the episode|it|fountaining) (?:has )?(?:ended|ceased|stopped)\b/.test(l))
 return ended||stopped?'ENDED':began?'STARTED':''
}
