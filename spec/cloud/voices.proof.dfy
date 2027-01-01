lemma AddOneStr(xs: seq<string>, v: string)
  ensures forall x :: x in xs + ProofLib.Filter((set_x: string) => !((set_x in xs)), [v]) <==> x in xs || x == v
{
  forall x
    ensures x in xs + ProofLib.Filter((set_x: string) => !((set_x in xs)), [v]) <==> x in xs || x == v
  {
    ProofLib.FilterMember((set_x: string) => !((set_x in xs)), [v], x);
  }
}

lemma copyVoice_ensures(s: Voices, voiceId: string, sentenceId: string, account: string, allowed: int, heard: bool, agreed: bool, replacedId: string)
  ensures (inv(s) ==> canCopyVoice(s, voiceId, sentenceId, account, allowed, heard, agreed, replacedId) ==> alwaysEveryVoiceHasItsOwnReadSentence(copyVoice(s, voiceId, sentenceId, account, allowed, heard, agreed, replacedId)))
  ensures (inv(s) ==> canCopyVoice(s, voiceId, sentenceId, account, allowed, heard, agreed, replacedId) ==> stepAUsedSentenceStaysUsed(s, copyVoice(s, voiceId, sentenceId, account, allowed, heard, agreed, replacedId)))
  ensures (inv(s) ==> canCopyVoice(s, voiceId, sentenceId, account, allowed, heard, agreed, replacedId) ==> stepAVoiceStartsOnlyWithAFreshSentence(s, "copyVoice", copyVoice(s, voiceId, sentenceId, account, allowed, heard, agreed, replacedId)))
  ensures (inv(s) ==> canCopyVoice(s, voiceId, sentenceId, account, allowed, heard, agreed, replacedId) ==> stepTheOldVoiceGoesOnlyWhenTheNewOneIsThere(s, "copyVoice", copyVoice(s, voiceId, sentenceId, account, allowed, heard, agreed, replacedId)))
  ensures (inv(s) ==> canCopyVoice(s, voiceId, sentenceId, account, allowed, heard, agreed, replacedId) ==> stepAVoiceNeverChangesHandsOrComesBack(s, copyVoice(s, voiceId, sentenceId, account, allowed, heard, agreed, replacedId)))
  ensures (inv(s) ==> canCopyVoice(s, voiceId, sentenceId, account, allowed, heard, agreed, replacedId) ==> stepAVoiceIsGoneOnlyAfterItWasRemoved(s, copyVoice(s, voiceId, sentenceId, account, allowed, heard, agreed, replacedId)))
  ensures (inv(s) ==> canCopyVoice(s, voiceId, sentenceId, account, allowed, heard, agreed, replacedId) ==> stepNoVoiceEndsByItselfInTheFirstWeek(s, "copyVoice", copyVoice(s, voiceId, sentenceId, account, allowed, heard, agreed, replacedId)))
{
  if inv(s) && canCopyVoice(s, voiceId, sentenceId, account, allowed, heard, agreed, replacedId) {
    var after := copyVoice(s, voiceId, sentenceId, account, allowed, heard, agreed, replacedId);
    assert after.voiceIds == s.voiceIds + ProofLib.Filter((set_x: string) => !((set_x in s.voiceIds)), [voiceId]);
    AddOneStr(s.voiceIds, voiceId);
    forall id | id in after.voiceIds
      ensures voiceOf(after, id) ==
        if id == voiceId then CopiedVoice(account, sentenceId, s.clock, VoiceLive)
        else if id == replacedId && takesThePlaceOf(s, replacedId, account) then voiceOf(s, id).(status := VoiceRemoved)
        else voiceOf(s, id)
      ensures id != voiceId ==> id in s.voiceIds && voiceOf(s, id).sentenceId != sentenceId
    {}
  }
}
