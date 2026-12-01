lemma AddOneStr(xs: seq<string>, v: string)
  ensures forall x :: x in xs + ProofLib.Filter((set_x: string) => !((set_x in xs)), [v]) <==> x in xs || x == v
{
  forall x
    ensures x in xs + ProofLib.Filter((set_x: string) => !((set_x in xs)), [v]) <==> x in xs || x == v
  {
    ProofLib.FilterMember((set_x: string) => !((set_x in xs)), [v], x);
  }
}

lemma VoicesBridge(s: VoiceState)
  ensures alwaysVoicesUniqueAndClonesConsented(s) <==>
    ((forall v :: v in s.voices ==>
        v.voiceId != "" && v.name != "" && v.language != "" &&
        v.voiceId in s.voiceIds &&
        |ProofLib.Filter((other: VoiceRecord) => (other.voiceId == v.voiceId), s.voices)| == 1 &&
        voiceConsentValid(v.cloned, v.consentRecorded)) &&
     (forall id :: id in s.voiceIds ==> exists v :: v in s.voices && v.voiceId == id))
{}

lemma JobsBridge(s: VoiceState)
  ensures alwaysJobsUniqueAndActiveReferenceActiveVoices(s) <==>
    ((forall j :: j in s.jobs ==>
        j.jobId != "" && j.voiceId != "" &&
        j.jobId in s.jobIds &&
        |ProofLib.Filter((other: SynthesisJob) => (other.jobId == j.jobId), s.jobs)| == 1 &&
        j.voiceId in s.voiceIds &&
        (j.status.JobActive? ==> findVoice(s.voices, j.voiceId).active)) &&
     (forall id :: id in s.jobIds ==> exists j :: j in s.jobs && j.jobId == id))
{}

lemma FindVoiceBridge(voices: seq<VoiceRecord>, voiceId: string)
  ensures findVoice(voices, voiceId) ==
    (if (0 < |ProofLib.Filter((v: VoiceRecord) => (v.voiceId == voiceId), voices)|) then ProofLib.Filter((v: VoiceRecord) => (v.voiceId == voiceId), voices)[0] else emptyVoice)
{}

lemma FindJobBridge(jobs: seq<SynthesisJob>, jobId: string)
  ensures findJob(jobs, jobId) ==
    (if (0 < |ProofLib.Filter((j: SynthesisJob) => (j.jobId == jobId), jobs)|) then ProofLib.Filter((j: SynthesisJob) => (j.jobId == jobId), jobs)[0] else emptyJob)
{}

lemma FindVoiceAt(voices: seq<VoiceRecord>, target: VoiceRecord)
  requires target in voices
  requires |ProofLib.Filter((other: VoiceRecord) => (other.voiceId == target.voiceId), voices)| == 1
  ensures findVoice(voices, target.voiceId) == target
{
  FindVoiceBridge(voices, target.voiceId);
  var p := (v: VoiceRecord) => (v.voiceId == target.voiceId);
  var q := (other: VoiceRecord) => (other.voiceId == target.voiceId);
  ProofLib.FilterSamePredicate(p, q, voices);
  var f := ProofLib.Filter(p, voices);
  ProofLib.FilterMember(p, voices, target);
  assert target in f;
  assert |f| == 1;
  assert f[0] == target;
}

lemma FindJobAt(jobs: seq<SynthesisJob>, target: SynthesisJob)
  requires target in jobs
  requires |ProofLib.Filter((other: SynthesisJob) => (other.jobId == target.jobId), jobs)| == 1
  ensures findJob(jobs, target.jobId) == target
{
  FindJobBridge(jobs, target.jobId);
  var p := (j: SynthesisJob) => (j.jobId == target.jobId);
  var q := (other: SynthesisJob) => (other.jobId == target.jobId);
  ProofLib.FilterSamePredicate(p, q, jobs);
  var f := ProofLib.Filter(p, jobs);
  ProofLib.FilterMember(p, jobs, target);
  assert target in f;
  assert |f| == 1;
  assert f[0] == target;
}

lemma AllVoicesAndJobsFindSelf(s: VoiceState)
  requires inv(s)
  ensures forall v :: v in s.voices ==> findVoice(s.voices, v.voiceId) == v
  ensures forall j :: j in s.jobs ==> findJob(s.jobs, j.jobId) == j
{
  VoicesBridge(s);
  JobsBridge(s);
  forall v | v in s.voices
    ensures findVoice(s.voices, v.voiceId) == v
  {
    FindVoiceAt(s.voices, v);
  }
  forall j | j in s.jobs
    ensures findJob(s.jobs, j.jobId) == j
  {
    FindJobAt(s.jobs, j);
  }
}

lemma AppendVoicePreservesInv(s: VoiceState, after: VoiceState, added: VoiceRecord)
  requires inv(s)
  requires added.voiceId != "" && added.name != "" && added.language != ""
  requires !(added.voiceId in s.voiceIds) && voiceConsentValid(added.cloned, added.consentRecorded)
  requires after.voiceIds == s.voiceIds + ProofLib.Filter((set_x: string) => !((set_x in s.voiceIds)), [added.voiceId])
  requires after.voices == s.voices + [added]
  requires after.jobIds == s.jobIds && after.jobs == s.jobs
  ensures alwaysVoicesUniqueAndClonesConsented(after)
  ensures alwaysJobsUniqueAndActiveReferenceActiveVoices(after)
  ensures forall v :: v in s.voices ==> findVoice(after.voices, v.voiceId) == v
{
  AllVoicesAndJobsFindSelf(s);
  VoicesBridge(s);
  VoicesBridge(after);
  JobsBridge(s);
  JobsBridge(after);
  AddOneStr(s.voiceIds, added.voiceId);
  forall v | v in after.voices
    ensures |ProofLib.Filter((other: VoiceRecord) => (other.voiceId == v.voiceId), after.voices)| == 1
  {
    var p := (other: VoiceRecord) => (other.voiceId == v.voiceId);
    ProofLib.FilterAppend(p, s.voices, added);
    if v == added {
      ProofLib.FilterNone(p, s.voices);
    } else {
      assert v in s.voices;
      assert v.voiceId != added.voiceId;
    }
  }
  forall v | v in s.voices
    ensures findVoice(after.voices, v.voiceId) == v
  {
    FindVoiceAt(after.voices, v);
  }
  forall j | j in after.jobs
    ensures j.voiceId in after.voiceIds
    ensures j.status.JobActive? ==> findVoice(after.voices, j.voiceId).active
  {
    assert j in s.jobs;
    var v :| v in s.voices && v.voiceId == j.voiceId;
    assert findVoice(s.voices, j.voiceId) == v;
    assert findVoice(after.voices, j.voiceId) == v;
  }
}

lemma MapPreservesVoices(s: VoiceState, after: VoiceState)
  requires alwaysVoicesUniqueAndClonesConsented(s)
  requires after.voiceIds == s.voiceIds
  requires |after.voices| == |s.voices|
  requires forall i :: 0 <= i < |s.voices| ==>
    after.voices[i].voiceId == s.voices[i].voiceId &&
    after.voices[i].name == s.voices[i].name &&
    after.voices[i].language == s.voices[i].language &&
    after.voices[i].cloned == s.voices[i].cloned &&
    after.voices[i].consentRecorded == s.voices[i].consentRecorded
  ensures alwaysVoicesUniqueAndClonesConsented(after)
  ensures forall i :: 0 <= i < |s.voices| ==> findVoice(after.voices, s.voices[i].voiceId) == after.voices[i]
{
  VoicesBridge(s);
  VoicesBridge(after);
  forall i | 0 <= i < |s.voices|
    ensures |ProofLib.Filter((other: VoiceRecord) => (other.voiceId == after.voices[i].voiceId), after.voices)| == 1
    ensures findVoice(after.voices, s.voices[i].voiceId) == after.voices[i]
  {
    var p := (other: VoiceRecord) => (other.voiceId == s.voices[i].voiceId);
    assert s.voices[i] in s.voices;
    ProofLib.FilterLengthPointwise(p, p, s.voices, after.voices);
    FindVoiceAt(after.voices, after.voices[i]);
  }
  forall id | id in after.voiceIds
    ensures exists v :: v in after.voices && v.voiceId == id
  {
    var orig :| orig in s.voices && orig.voiceId == id;
    var i :| 0 <= i < |s.voices| && s.voices[i] == orig;
    assert after.voices[i] in after.voices && after.voices[i].voiceId == id;
  }
}

lemma MapPreservesJobs(s: VoiceState, after: VoiceState)
  requires alwaysJobsUniqueAndActiveReferenceActiveVoices(s)
  requires after.jobIds == s.jobIds && after.voiceIds == s.voiceIds && after.voices == s.voices
  requires |after.jobs| == |s.jobs|
  requires forall i :: 0 <= i < |s.jobs| ==>
    after.jobs[i].jobId == s.jobs[i].jobId &&
    after.jobs[i].voiceId == s.jobs[i].voiceId &&
    (after.jobs[i].status.JobActive? ==> s.jobs[i].status.JobActive?)
  ensures alwaysJobsUniqueAndActiveReferenceActiveVoices(after)
  ensures forall i :: 0 <= i < |s.jobs| ==> findJob(after.jobs, s.jobs[i].jobId) == after.jobs[i]
{
  JobsBridge(s);
  JobsBridge(after);
  forall i | 0 <= i < |s.jobs|
    ensures |ProofLib.Filter((other: SynthesisJob) => (other.jobId == after.jobs[i].jobId), after.jobs)| == 1
    ensures findJob(after.jobs, s.jobs[i].jobId) == after.jobs[i]
  {
    var p := (other: SynthesisJob) => (other.jobId == s.jobs[i].jobId);
    assert s.jobs[i] in s.jobs;
    ProofLib.FilterLengthPointwise(p, p, s.jobs, after.jobs);
    FindJobAt(after.jobs, after.jobs[i]);
  }
  forall id | id in after.jobIds
    ensures exists j :: j in after.jobs && j.jobId == id
  {
    var orig :| orig in s.jobs && orig.jobId == id;
    var i :| 0 <= i < |s.jobs| && s.jobs[i] == orig;
    assert after.jobs[i] in after.jobs && after.jobs[i].jobId == id;
  }
}

lemma setDaemonStatus_ensures(s: VoiceState, nextStatus: DaemonStatus)
  ensures (inv(s) ==> canSetDaemonStatus(s, nextStatus) ==> alwaysVoicesUniqueAndClonesConsented(setDaemonStatus(s, nextStatus)))
  ensures (inv(s) ==> canSetDaemonStatus(s, nextStatus) ==> alwaysJobsUniqueAndActiveReferenceActiveVoices(setDaemonStatus(s, nextStatus)))
  ensures (inv(s) ==> canSetDaemonStatus(s, nextStatus) ==> stepDeletedVoicesStayInactive(s, setDaemonStatus(s, nextStatus)))
  ensures (inv(s) ==> canSetDaemonStatus(s, nextStatus) ==> stepTerminalJobsStayTerminal(s, setDaemonStatus(s, nextStatus)))
{
  if inv(s) && canSetDaemonStatus(s, nextStatus) {
    AllVoicesAndJobsFindSelf(s);
  }
}

lemma registerVoice_ensures(s: VoiceState, voiceId: string, name: string, engine: VoiceEngineKind, language: string, access: VoiceAccess)
  ensures (inv(s) ==> canRegisterVoice(s, voiceId, name, engine, language, access) ==> alwaysVoicesUniqueAndClonesConsented(registerVoice(s, voiceId, name, engine, language, access)))
  ensures (inv(s) ==> canRegisterVoice(s, voiceId, name, engine, language, access) ==> alwaysJobsUniqueAndActiveReferenceActiveVoices(registerVoice(s, voiceId, name, engine, language, access)))
  ensures (inv(s) ==> canRegisterVoice(s, voiceId, name, engine, language, access) ==> stepDeletedVoicesStayInactive(s, registerVoice(s, voiceId, name, engine, language, access)))
  ensures (inv(s) ==> canRegisterVoice(s, voiceId, name, engine, language, access) ==> stepTerminalJobsStayTerminal(s, registerVoice(s, voiceId, name, engine, language, access)))
{
  if inv(s) && canRegisterVoice(s, voiceId, name, engine, language, access) {
    AllVoicesAndJobsFindSelf(s);
    var after := registerVoice(s, voiceId, name, engine, language, access);
    var added := VoiceRecord(voiceId, name, engine, language, false, access, false, true);
    assert after.voiceIds == s.voiceIds + ProofLib.Filter((set_x: string) => !((set_x in s.voiceIds)), [voiceId]);
    AppendVoicePreservesInv(s, after, added);
  }
}

lemma cloneVoice_ensures(s: VoiceState, voiceId: string, name: string, engine: VoiceEngineKind, language: string, access: VoiceAccess, speakerConsent: bool)
  ensures (inv(s) ==> canCloneVoice(s, voiceId, name, engine, language, access, speakerConsent) ==> alwaysVoicesUniqueAndClonesConsented(cloneVoice(s, voiceId, name, engine, language, access, speakerConsent)))
  ensures (inv(s) ==> canCloneVoice(s, voiceId, name, engine, language, access, speakerConsent) ==> alwaysJobsUniqueAndActiveReferenceActiveVoices(cloneVoice(s, voiceId, name, engine, language, access, speakerConsent)))
  ensures (inv(s) ==> canCloneVoice(s, voiceId, name, engine, language, access, speakerConsent) ==> stepDeletedVoicesStayInactive(s, cloneVoice(s, voiceId, name, engine, language, access, speakerConsent)))
  ensures (inv(s) ==> canCloneVoice(s, voiceId, name, engine, language, access, speakerConsent) ==> stepTerminalJobsStayTerminal(s, cloneVoice(s, voiceId, name, engine, language, access, speakerConsent)))
{
  if inv(s) && canCloneVoice(s, voiceId, name, engine, language, access, speakerConsent) {
    AllVoicesAndJobsFindSelf(s);
    var after := cloneVoice(s, voiceId, name, engine, language, access, speakerConsent);
    var added := VoiceRecord(voiceId, name, engine, language, true, access, speakerConsent, true);
    assert after.voiceIds == s.voiceIds + ProofLib.Filter((set_x: string) => !((set_x in s.voiceIds)), [voiceId]);
    AppendVoicePreservesInv(s, after, added);
  }
}

lemma deleteVoice_ensures(s: VoiceState, voiceId: string)
  ensures (inv(s) ==> canDeleteVoice(s, voiceId) ==> alwaysVoicesUniqueAndClonesConsented(deleteVoice(s, voiceId)))
  ensures (inv(s) ==> canDeleteVoice(s, voiceId) ==> alwaysJobsUniqueAndActiveReferenceActiveVoices(deleteVoice(s, voiceId)))
  ensures (inv(s) ==> canDeleteVoice(s, voiceId) ==> stepDeletedVoicesStayInactive(s, deleteVoice(s, voiceId)))
  ensures (inv(s) ==> canDeleteVoice(s, voiceId) ==> stepTerminalJobsStayTerminal(s, deleteVoice(s, voiceId)))
{
  if inv(s) && canDeleteVoice(s, voiceId) {
    AllVoicesAndJobsFindSelf(s);
    var after := deleteVoice(s, voiceId);
    MapPreservesVoices(s, after);
    JobsBridge(s);
    JobsBridge(after);
    forall j | j in after.jobs
      ensures j.status.JobActive? ==> findVoice(after.voices, j.voiceId).active
    {
      if j.status.JobActive? {
        assert j in s.jobs;
        assert j.voiceId != voiceId;
        var orig :| orig in s.voices && orig.voiceId == j.voiceId;
        var i :| 0 <= i < |s.voices| && s.voices[i] == orig;
        assert after.voices[i] == orig;
        assert findVoice(after.voices, j.voiceId) == orig;
      }
    }
  }
}

lemma startSynthesis_ensures(s: VoiceState, jobId: string, voiceId: string)
  ensures (inv(s) ==> canStartSynthesis(s, jobId, voiceId) ==> alwaysVoicesUniqueAndClonesConsented(startSynthesis(s, jobId, voiceId)))
  ensures (inv(s) ==> canStartSynthesis(s, jobId, voiceId) ==> alwaysJobsUniqueAndActiveReferenceActiveVoices(startSynthesis(s, jobId, voiceId)))
  ensures (inv(s) ==> canStartSynthesis(s, jobId, voiceId) ==> stepDeletedVoicesStayInactive(s, startSynthesis(s, jobId, voiceId)))
  ensures (inv(s) ==> canStartSynthesis(s, jobId, voiceId) ==> stepTerminalJobsStayTerminal(s, startSynthesis(s, jobId, voiceId)))
{
  if inv(s) && canStartSynthesis(s, jobId, voiceId) {
    AllVoicesAndJobsFindSelf(s);
    var after := startSynthesis(s, jobId, voiceId);
    var added := SynthesisJob(jobId, voiceId, SynthesisStatus.JobActive);
    JobsBridge(s);
    JobsBridge(after);
    assert after.jobIds == s.jobIds + ProofLib.Filter((set_x: string) => !((set_x in s.jobIds)), [jobId]);
    AddOneStr(s.jobIds, jobId);
    forall j | j in after.jobs
      ensures |ProofLib.Filter((other: SynthesisJob) => (other.jobId == j.jobId), after.jobs)| == 1
    {
      var p := (other: SynthesisJob) => (other.jobId == j.jobId);
      ProofLib.FilterAppend(p, s.jobs, added);
      if j == added {
        ProofLib.FilterNone(p, s.jobs);
      } else {
        assert j in s.jobs;
        assert j.jobId != jobId;
      }
    }
    forall j | j in s.jobs
      ensures findJob(after.jobs, j.jobId) == j
    {
      FindJobAt(after.jobs, j);
    }
  }
}

lemma completeSynthesis_ensures(s: VoiceState, jobId: string)
  ensures (inv(s) ==> canCompleteSynthesis(s, jobId) ==> alwaysVoicesUniqueAndClonesConsented(completeSynthesis(s, jobId)))
  ensures (inv(s) ==> canCompleteSynthesis(s, jobId) ==> alwaysJobsUniqueAndActiveReferenceActiveVoices(completeSynthesis(s, jobId)))
  ensures (inv(s) ==> canCompleteSynthesis(s, jobId) ==> stepDeletedVoicesStayInactive(s, completeSynthesis(s, jobId)))
  ensures (inv(s) ==> canCompleteSynthesis(s, jobId) ==> stepTerminalJobsStayTerminal(s, completeSynthesis(s, jobId)))
{
  if inv(s) && canCompleteSynthesis(s, jobId) {
    AllVoicesAndJobsFindSelf(s);
    var after := completeSynthesis(s, jobId);
    MapPreservesJobs(s, after);
  }
}

lemma failSynthesis_ensures(s: VoiceState, jobId: string)
  ensures (inv(s) ==> canFailSynthesis(s, jobId) ==> alwaysVoicesUniqueAndClonesConsented(failSynthesis(s, jobId)))
  ensures (inv(s) ==> canFailSynthesis(s, jobId) ==> alwaysJobsUniqueAndActiveReferenceActiveVoices(failSynthesis(s, jobId)))
  ensures (inv(s) ==> canFailSynthesis(s, jobId) ==> stepDeletedVoicesStayInactive(s, failSynthesis(s, jobId)))
  ensures (inv(s) ==> canFailSynthesis(s, jobId) ==> stepTerminalJobsStayTerminal(s, failSynthesis(s, jobId)))
{
  if inv(s) && canFailSynthesis(s, jobId) {
    AllVoicesAndJobsFindSelf(s);
    var after := failSynthesis(s, jobId);
    MapPreservesJobs(s, after);
  }
}
