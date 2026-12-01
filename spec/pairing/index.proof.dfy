lemma AddOneStr(xs: seq<string>, v: string)
  ensures forall x :: x in xs + ProofLib.Filter((set_x: string) => !((set_x in xs)), [v]) <==> x in xs || x == v
{
  forall x
    ensures x in xs + ProofLib.Filter((set_x: string) => !((set_x in xs)), [v]) <==> x in xs || x == v
  {
    ProofLib.FilterMember((set_x: string) => !((set_x in xs)), [v], x);
  }
}

lemma SessionIdsBridge(s: PairingState)
  ensures alwaysSessionIdsAreUniqueAndHumanGated(s) <==>
    (s.clock > 0 &&
     (forall p :: p in s.sessions ==>
        p.sessionId != "" && p.clientName != "" &&
        p.sessionId in s.sessionIds &&
        |ProofLib.Filter((other: PairingSession) => (other.sessionId == p.sessionId), s.sessions)| == 1 &&
        (p.status.PairPending? ==> (!p.humanApproved && p.tokenId == "" && p.expiresAt > s.clock)) &&
        (p.status.PairApproved? ==> (p.humanApproved && p.tokenId == "" && p.expiresAt > s.clock)) &&
        (p.status.PairCollected? ==> (p.humanApproved && p.tokenId != "")) &&
        ((p.status.PairExpired? || p.status.PairRevoked?) ==> p.tokenId == "")) &&
     (forall id :: id in s.sessionIds ==> exists p :: p in s.sessions && p.sessionId == id))
{}

lemma UserCodesBridge(s: PairingState)
  ensures alwaysUserCodesAreUnique(s) <==>
    (forall p :: p in s.sessions ==>
        p.userCode != "" &&
        p.userCode in s.userCodes &&
        |ProofLib.Filter((other: PairingSession) => (other.userCode == p.userCode), s.sessions)| == 1)
{}

lemma TokenIdsBridge(s: PairingState)
  ensures alwaysTokenIdsAreUniqueAndUnexpired(s) <==>
    ((forall t :: t in s.tokens ==>
        t.tokenId != "" && t.sessionId != "" && t.tokenHash != "" &&
        t.tokenId in s.tokenIds &&
        t.sessionId in s.sessionIds &&
        |ProofLib.Filter((other: IssuedToken) => (other.tokenId == t.tokenId), s.tokens)| == 1 &&
        findPairing(s.sessions, t.sessionId).status.PairCollected? &&
        findPairing(s.sessions, t.sessionId).tokenId == t.tokenId &&
        (t.status.TokenActive? ==> t.expiresAt > s.clock)) &&
     (forall id :: id in s.tokenIds ==> exists t :: t in s.tokens && t.tokenId == id))
{}

lemma SingleCollectionBridge(s: PairingState)
  ensures alwaysSingleCollectionPerSession(s) <==>
    (forall t :: t in s.tokens ==>
      |ProofLib.Filter((other: IssuedToken) => (other.sessionId == t.sessionId), s.tokens)| == 1)
{}

lemma FindPairingBridge(sessions: seq<PairingSession>, sessionId: string)
  ensures findPairing(sessions, sessionId) ==
    (if (0 < |ProofLib.Filter((p: PairingSession) => (p.sessionId == sessionId), sessions)|) then ProofLib.Filter((p: PairingSession) => (p.sessionId == sessionId), sessions)[0] else emptyPairing)
{}

lemma FindTokenBridge(tokens: seq<IssuedToken>, tokenId: string)
  ensures findToken(tokens, tokenId) ==
    (if (0 < |ProofLib.Filter((t: IssuedToken) => (t.tokenId == tokenId), tokens)|) then ProofLib.Filter((t: IssuedToken) => (t.tokenId == tokenId), tokens)[0] else emptyToken)
{}

lemma FindPairingAt(sessions: seq<PairingSession>, target: PairingSession)
  requires target in sessions
  requires |ProofLib.Filter((other: PairingSession) => (other.sessionId == target.sessionId), sessions)| == 1
  ensures findPairing(sessions, target.sessionId) == target
{
  FindPairingBridge(sessions, target.sessionId);
  var p := (x: PairingSession) => (x.sessionId == target.sessionId);
  var q := (other: PairingSession) => (other.sessionId == target.sessionId);
  ProofLib.FilterSamePredicate(p, q, sessions);
  var f := ProofLib.Filter(p, sessions);
  ProofLib.FilterMember(p, sessions, target);
  assert target in f;
  assert |f| == 1;
  assert f[0] == target;
}

lemma FindTokenAt(tokens: seq<IssuedToken>, target: IssuedToken)
  requires target in tokens
  requires |ProofLib.Filter((other: IssuedToken) => (other.tokenId == target.tokenId), tokens)| == 1
  ensures findToken(tokens, target.tokenId) == target
{
  FindTokenBridge(tokens, target.tokenId);
  var p := (x: IssuedToken) => (x.tokenId == target.tokenId);
  var q := (other: IssuedToken) => (other.tokenId == target.tokenId);
  ProofLib.FilterSamePredicate(p, q, tokens);
  var f := ProofLib.Filter(p, tokens);
  ProofLib.FilterMember(p, tokens, target);
  assert target in f;
  assert |f| == 1;
  assert f[0] == target;
}

lemma AllPairingFindSelf(s: PairingState)
  requires alwaysSessionIdsAreUniqueAndHumanGated(s)
  ensures forall p :: p in s.sessions ==> findPairing(s.sessions, p.sessionId) == p
{
  SessionIdsBridge(s);
  forall p | p in s.sessions
    ensures findPairing(s.sessions, p.sessionId) == p
  {
    FindPairingAt(s.sessions, p);
  }
}

lemma AllTokensFindSelf(s: PairingState)
  requires alwaysTokenIdsAreUniqueAndUnexpired(s)
  ensures forall t :: t in s.tokens ==> findToken(s.tokens, t.tokenId) == t
{
  TokenIdsBridge(s);
  forall t | t in s.tokens
    ensures findToken(s.tokens, t.tokenId) == t
  {
    FindTokenAt(s.tokens, t);
  }
}

lemma MapPreservesSessionIds(s: PairingState, after: PairingState)
  requires alwaysSessionIdsAreUniqueAndHumanGated(s)
  requires after.clock > 0 && after.sessionIds == s.sessionIds
  requires |after.sessions| == |s.sessions|
  requires forall i :: 0 <= i < |s.sessions| ==>
    after.sessions[i].sessionId == s.sessions[i].sessionId &&
    after.sessions[i].clientName == s.sessions[i].clientName &&
    (after.sessions[i].status.PairPending? ==> (!after.sessions[i].humanApproved && after.sessions[i].tokenId == "" && after.sessions[i].expiresAt > after.clock)) &&
    (after.sessions[i].status.PairApproved? ==> (after.sessions[i].humanApproved && after.sessions[i].tokenId == "" && after.sessions[i].expiresAt > after.clock)) &&
    (after.sessions[i].status.PairCollected? ==> (after.sessions[i].humanApproved && after.sessions[i].tokenId != "")) &&
    ((after.sessions[i].status.PairExpired? || after.sessions[i].status.PairRevoked?) ==> after.sessions[i].tokenId == "")
  ensures alwaysSessionIdsAreUniqueAndHumanGated(after)
  ensures forall i :: 0 <= i < |s.sessions| ==> findPairing(after.sessions, s.sessions[i].sessionId) == after.sessions[i]
{
  SessionIdsBridge(s);
  SessionIdsBridge(after);
  forall i | 0 <= i < |s.sessions|
    ensures |ProofLib.Filter((other: PairingSession) => (other.sessionId == after.sessions[i].sessionId), after.sessions)| == 1
    ensures findPairing(after.sessions, s.sessions[i].sessionId) == after.sessions[i]
  {
    var p := (other: PairingSession) => (other.sessionId == s.sessions[i].sessionId);
    assert s.sessions[i] in s.sessions;
    ProofLib.FilterLengthPointwise(p, p, s.sessions, after.sessions);
    FindPairingAt(after.sessions, after.sessions[i]);
  }
  forall id | id in after.sessionIds
    ensures exists p :: p in after.sessions && p.sessionId == id
  {
    var orig :| orig in s.sessions && orig.sessionId == id;
    var i :| 0 <= i < |s.sessions| && s.sessions[i] == orig;
    assert after.sessions[i] in after.sessions && after.sessions[i].sessionId == id;
  }
}

lemma MapPreservesUserCodes(s: PairingState, after: PairingState)
  requires alwaysUserCodesAreUnique(s)
  requires after.userCodes == s.userCodes
  requires |after.sessions| == |s.sessions|
  requires forall i :: 0 <= i < |s.sessions| ==> after.sessions[i].userCode == s.sessions[i].userCode
  ensures alwaysUserCodesAreUnique(after)
{
  UserCodesBridge(s);
  UserCodesBridge(after);
  forall i | 0 <= i < |s.sessions|
    ensures |ProofLib.Filter((other: PairingSession) => (other.userCode == after.sessions[i].userCode), after.sessions)| == 1
  {
    var p := (other: PairingSession) => (other.userCode == s.sessions[i].userCode);
    assert s.sessions[i] in s.sessions;
    ProofLib.FilterLengthPointwise(p, p, s.sessions, after.sessions);
  }
}

lemma MapPreservesTokenIds(s: PairingState, after: PairingState)
  requires alwaysTokenIdsAreUniqueAndUnexpired(s)
  requires after.tokenIds == s.tokenIds && after.sessionIds == s.sessionIds
  requires |after.tokens| == |s.tokens|
  requires forall i :: 0 <= i < |s.tokens| ==>
    after.tokens[i].tokenId == s.tokens[i].tokenId &&
    after.tokens[i].sessionId == s.tokens[i].sessionId &&
    after.tokens[i].tokenHash == s.tokens[i].tokenHash &&
    findPairing(after.sessions, after.tokens[i].sessionId).status.PairCollected? &&
    findPairing(after.sessions, after.tokens[i].sessionId).tokenId == after.tokens[i].tokenId &&
    (after.tokens[i].status.TokenActive? ==> after.tokens[i].expiresAt > after.clock)
  ensures alwaysTokenIdsAreUniqueAndUnexpired(after)
  ensures forall i :: 0 <= i < |s.tokens| ==> findToken(after.tokens, s.tokens[i].tokenId) == after.tokens[i]
{
  TokenIdsBridge(s);
  TokenIdsBridge(after);
  forall i | 0 <= i < |s.tokens|
    ensures |ProofLib.Filter((other: IssuedToken) => (other.tokenId == after.tokens[i].tokenId), after.tokens)| == 1
    ensures findToken(after.tokens, s.tokens[i].tokenId) == after.tokens[i]
  {
    var p := (other: IssuedToken) => (other.tokenId == s.tokens[i].tokenId);
    assert s.tokens[i] in s.tokens;
    ProofLib.FilterLengthPointwise(p, p, s.tokens, after.tokens);
    FindTokenAt(after.tokens, after.tokens[i]);
  }
  forall id | id in after.tokenIds
    ensures exists t :: t in after.tokens && t.tokenId == id
  {
    var orig :| orig in s.tokens && orig.tokenId == id;
    var i :| 0 <= i < |s.tokens| && s.tokens[i] == orig;
    assert after.tokens[i] in after.tokens && after.tokens[i].tokenId == id;
  }
}

lemma MapPreservesSingleCollection(s: PairingState, after: PairingState)
  requires alwaysSingleCollectionPerSession(s)
  requires |after.tokens| == |s.tokens|
  requires forall i :: 0 <= i < |s.tokens| ==> after.tokens[i].sessionId == s.tokens[i].sessionId
  ensures alwaysSingleCollectionPerSession(after)
{
  SingleCollectionBridge(s);
  SingleCollectionBridge(after);
  forall i | 0 <= i < |s.tokens|
    ensures |ProofLib.Filter((other: IssuedToken) => (other.sessionId == after.tokens[i].sessionId), after.tokens)| == 1
  {
    var p := (other: IssuedToken) => (other.sessionId == s.tokens[i].sessionId);
    assert s.tokens[i] in s.tokens;
    ProofLib.FilterLengthPointwise(p, p, s.tokens, after.tokens);
  }
}

lemma AppendSessionPreservesIds(s: PairingState, after: PairingState, added: PairingSession)
  requires alwaysSessionIdsAreUniqueAndHumanGated(s)
  requires after.clock == s.clock
  requires added.sessionId != "" && added.clientName != "" && !(added.sessionId in s.sessionIds)
  requires added.status.PairPending? && !added.humanApproved && added.tokenId == "" && added.expiresAt > s.clock
  requires after.sessionIds == s.sessionIds + ProofLib.Filter((set_x: string) => !((set_x in s.sessionIds)), [added.sessionId])
  requires after.sessions == s.sessions + [added]
  ensures alwaysSessionIdsAreUniqueAndHumanGated(after)
  ensures forall p :: p in s.sessions ==> findPairing(after.sessions, p.sessionId) == p
  ensures forall id :: id in s.sessionIds ==> id in after.sessionIds
{
  SessionIdsBridge(s);
  SessionIdsBridge(after);
  AddOneStr(s.sessionIds, added.sessionId);
  forall p | p in after.sessions
    ensures |ProofLib.Filter((other: PairingSession) => (other.sessionId == p.sessionId), after.sessions)| == 1
  {
    var q := (other: PairingSession) => (other.sessionId == p.sessionId);
    ProofLib.FilterAppend(q, s.sessions, added);
    if p == added {
      ProofLib.FilterNone(q, s.sessions);
    } else {
      assert p in s.sessions;
      assert p.sessionId != added.sessionId;
    }
  }
  forall p | p in s.sessions
    ensures findPairing(after.sessions, p.sessionId) == p
  {
    FindPairingAt(after.sessions, p);
  }
}

lemma AppendSessionPreservesUserCodes(s: PairingState, after: PairingState, added: PairingSession)
  requires alwaysUserCodesAreUnique(s)
  requires added.userCode != "" && !(added.userCode in s.userCodes)
  requires after.userCodes == s.userCodes + ProofLib.Filter((set_x: string) => !((set_x in s.userCodes)), [added.userCode])
  requires after.sessions == s.sessions + [added]
  ensures alwaysUserCodesAreUnique(after)
{
  UserCodesBridge(s);
  UserCodesBridge(after);
  AddOneStr(s.userCodes, added.userCode);
  forall p | p in after.sessions
    ensures |ProofLib.Filter((other: PairingSession) => (other.userCode == p.userCode), after.sessions)| == 1
  {
    var q := (other: PairingSession) => (other.userCode == p.userCode);
    ProofLib.FilterAppend(q, s.sessions, added);
    if p == added {
      ProofLib.FilterNone(q, s.sessions);
    } else {
      assert p in s.sessions;
      assert p.userCode != added.userCode;
    }
  }
}

lemma KeepTokensUnchangedPreservesTokens(s: PairingState, after: PairingState)
  requires alwaysTokenIdsAreUniqueAndUnexpired(s)
  requires after.clock == s.clock && after.tokenIds == s.tokenIds && after.tokens == s.tokens
  requires forall t :: t in s.tokens ==> t.sessionId in after.sessionIds && findPairing(after.sessions, t.sessionId).status.PairCollected? && findPairing(after.sessions, t.sessionId).tokenId == t.tokenId
  ensures alwaysTokenIdsAreUniqueAndUnexpired(after)
{
  TokenIdsBridge(s);
  TokenIdsBridge(after);
}

lemma AppendTokenPreservesTokenIds(s: PairingState, after: PairingState, added: IssuedToken)
  requires alwaysTokenIdsAreUniqueAndUnexpired(s)
  requires after.clock == s.clock && after.sessionIds == s.sessionIds
  requires added.tokenId != "" && added.sessionId != "" && added.tokenHash != ""
  requires !(added.tokenId in s.tokenIds) && added.sessionId in s.sessionIds
  requires added.status.TokenActive? && added.expiresAt > after.clock
  requires after.tokenIds == s.tokenIds + ProofLib.Filter((set_x: string) => !((set_x in s.tokenIds)), [added.tokenId])
  requires after.tokens == s.tokens + [added]
  requires forall t :: t in after.tokens ==> findPairing(after.sessions, t.sessionId).status.PairCollected? && findPairing(after.sessions, t.sessionId).tokenId == t.tokenId
  ensures alwaysTokenIdsAreUniqueAndUnexpired(after)
  ensures forall t :: t in s.tokens ==> findToken(after.tokens, t.tokenId) == t
{
  TokenIdsBridge(s);
  TokenIdsBridge(after);
  AddOneStr(s.tokenIds, added.tokenId);
  forall t | t in after.tokens
    ensures |ProofLib.Filter((other: IssuedToken) => (other.tokenId == t.tokenId), after.tokens)| == 1
  {
    var q := (other: IssuedToken) => (other.tokenId == t.tokenId);
    ProofLib.FilterAppend(q, s.tokens, added);
    if t == added {
      ProofLib.FilterNone(q, s.tokens);
    } else {
      assert t in s.tokens;
      assert t.tokenId != added.tokenId;
    }
  }
  forall t | t in s.tokens
    ensures findToken(after.tokens, t.tokenId) == t
  {
    FindTokenAt(after.tokens, t);
  }
}

lemma AppendTokenPreservesSingleCollection(s: PairingState, after: PairingState, added: IssuedToken)
  requires alwaysSingleCollectionPerSession(s)
  requires forall t :: t in s.tokens ==> t.sessionId != added.sessionId
  requires after.tokens == s.tokens + [added]
  ensures alwaysSingleCollectionPerSession(after)
{
  SingleCollectionBridge(s);
  SingleCollectionBridge(after);
  forall t | t in after.tokens
    ensures |ProofLib.Filter((other: IssuedToken) => (other.sessionId == t.sessionId), after.tokens)| == 1
  {
    var q := (other: IssuedToken) => (other.sessionId == t.sessionId);
    ProofLib.FilterAppend(q, s.tokens, added);
    if t == added {
      ProofLib.FilterNone(q, s.tokens);
    } else {
      assert t in s.tokens;
      assert t.sessionId != added.sessionId;
    }
  }
}

lemma startPairing_ensures(s: PairingState, sessionId: string, userCode: string, clientName: string, expiresAt: int)
  ensures (inv(s) ==> canStartPairing(s, sessionId, userCode, clientName, expiresAt) ==> alwaysSessionIdsAreUniqueAndHumanGated(startPairing(s, sessionId, userCode, clientName, expiresAt)))
  ensures (inv(s) ==> canStartPairing(s, sessionId, userCode, clientName, expiresAt) ==> alwaysUserCodesAreUnique(startPairing(s, sessionId, userCode, clientName, expiresAt)))
  ensures (inv(s) ==> canStartPairing(s, sessionId, userCode, clientName, expiresAt) ==> alwaysTokenIdsAreUniqueAndUnexpired(startPairing(s, sessionId, userCode, clientName, expiresAt)))
  ensures (inv(s) ==> canStartPairing(s, sessionId, userCode, clientName, expiresAt) ==> alwaysSingleCollectionPerSession(startPairing(s, sessionId, userCode, clientName, expiresAt)))
  ensures (inv(s) ==> canStartPairing(s, sessionId, userCode, clientName, expiresAt) ==> stepClockAndTerminalPairingMonotonic(s, startPairing(s, sessionId, userCode, clientName, expiresAt)))
{
  if inv(s) && canStartPairing(s, sessionId, userCode, clientName, expiresAt) {
    AllPairingFindSelf(s);
    AllTokensFindSelf(s);
    var after := startPairing(s, sessionId, userCode, clientName, expiresAt);
    var added := PairingSession(sessionId, userCode, clientName, false, PairingStatus.PairPending, expiresAt, "");
    assert after.sessionIds == s.sessionIds + ProofLib.Filter((set_x: string) => !((set_x in s.sessionIds)), [sessionId]);
    assert after.userCodes == s.userCodes + ProofLib.Filter((set_x: string) => !((set_x in s.userCodes)), [userCode]);
    AppendSessionPreservesIds(s, after, added);
    AppendSessionPreservesUserCodes(s, after, added);
    forall t | t in s.tokens
      ensures t.sessionId in after.sessionIds
      ensures findPairing(after.sessions, t.sessionId).status.PairCollected?
      ensures findPairing(after.sessions, t.sessionId).tokenId == t.tokenId
    {
      var p :| p in s.sessions && p.sessionId == t.sessionId;
      assert findPairing(s.sessions, t.sessionId) == p;
      assert findPairing(after.sessions, t.sessionId) == p;
    }
    KeepTokensUnchangedPreservesTokens(s, after);
  }
}

lemma approvePairing_ensures(s: PairingState, sessionId: string, humanConfirmed: bool)
  ensures (inv(s) ==> canApprovePairing(s, sessionId, humanConfirmed) ==> alwaysSessionIdsAreUniqueAndHumanGated(approvePairing(s, sessionId, humanConfirmed)))
  ensures (inv(s) ==> canApprovePairing(s, sessionId, humanConfirmed) ==> alwaysUserCodesAreUnique(approvePairing(s, sessionId, humanConfirmed)))
  ensures (inv(s) ==> canApprovePairing(s, sessionId, humanConfirmed) ==> alwaysTokenIdsAreUniqueAndUnexpired(approvePairing(s, sessionId, humanConfirmed)))
  ensures (inv(s) ==> canApprovePairing(s, sessionId, humanConfirmed) ==> alwaysSingleCollectionPerSession(approvePairing(s, sessionId, humanConfirmed)))
  ensures (inv(s) ==> canApprovePairing(s, sessionId, humanConfirmed) ==> stepClockAndTerminalPairingMonotonic(s, approvePairing(s, sessionId, humanConfirmed)))
{
  if inv(s) && canApprovePairing(s, sessionId, humanConfirmed) {
    AllPairingFindSelf(s);
    AllTokensFindSelf(s);
    var after := approvePairing(s, sessionId, humanConfirmed);
    MapPreservesSessionIds(s, after);
    MapPreservesUserCodes(s, after);
    forall t | t in s.tokens
      ensures findPairing(after.sessions, t.sessionId).status.PairCollected?
      ensures findPairing(after.sessions, t.sessionId).tokenId == t.tokenId
    {
      var orig :| orig in s.sessions && orig.sessionId == t.sessionId;
      var i :| 0 <= i < |s.sessions| && s.sessions[i] == orig;
      assert orig.status.PairCollected?;
      assert orig.sessionId != sessionId;
      assert after.sessions[i] == orig;
      assert findPairing(after.sessions, t.sessionId) == orig;
    }
    KeepTokensUnchangedPreservesTokens(s, after);
  }
}

lemma collectPairing_ensures(s: PairingState, sessionId: string, tokenId: string, tokenHash: string, secretToken: string, tokenExpiresAt: int)
  ensures (inv(s) ==> canCollectPairing(s, sessionId, tokenId, tokenHash, tokenExpiresAt) ==> alwaysSessionIdsAreUniqueAndHumanGated(collectPairing(s, sessionId, tokenId, tokenHash, secretToken, tokenExpiresAt)))
  ensures (inv(s) ==> canCollectPairing(s, sessionId, tokenId, tokenHash, tokenExpiresAt) ==> alwaysUserCodesAreUnique(collectPairing(s, sessionId, tokenId, tokenHash, secretToken, tokenExpiresAt)))
  ensures (inv(s) ==> canCollectPairing(s, sessionId, tokenId, tokenHash, tokenExpiresAt) ==> alwaysTokenIdsAreUniqueAndUnexpired(collectPairing(s, sessionId, tokenId, tokenHash, secretToken, tokenExpiresAt)))
  ensures (inv(s) ==> canCollectPairing(s, sessionId, tokenId, tokenHash, tokenExpiresAt) ==> alwaysSingleCollectionPerSession(collectPairing(s, sessionId, tokenId, tokenHash, secretToken, tokenExpiresAt)))
  ensures (inv(s) ==> canCollectPairing(s, sessionId, tokenId, tokenHash, tokenExpiresAt) ==> stepClockAndTerminalPairingMonotonic(s, collectPairing(s, sessionId, tokenId, tokenHash, secretToken, tokenExpiresAt)))
{
  if inv(s) && canCollectPairing(s, sessionId, tokenId, tokenHash, tokenExpiresAt) {
    AllPairingFindSelf(s);
    AllTokensFindSelf(s);
    var after := collectPairing(s, sessionId, tokenId, tokenHash, secretToken, tokenExpiresAt);
    var added := IssuedToken(tokenId, sessionId, tokenHash, TokenStatus.TokenActive, tokenExpiresAt);
    MapPreservesSessionIds(s, after);
    MapPreservesUserCodes(s, after);
    var targetSession :| targetSession in s.sessions && targetSession.sessionId == sessionId;
    var targetIdx :| 0 <= targetIdx < |s.sessions| && s.sessions[targetIdx] == targetSession;
    assert findPairing(s.sessions, sessionId) == targetSession;
    assert targetSession.status.PairApproved?;
    assert findPairing(after.sessions, sessionId) == after.sessions[targetIdx];
    assert after.sessions[targetIdx].status.PairCollected?;
    assert after.sessions[targetIdx].tokenId == tokenId;
    forall t | t in s.tokens
      ensures t.sessionId != sessionId
    {
      if t.sessionId == sessionId {
        assert findPairing(s.sessions, t.sessionId) == targetSession;
      }
    }
    forall t | t in after.tokens
      ensures findPairing(after.sessions, t.sessionId).status.PairCollected?
      ensures findPairing(after.sessions, t.sessionId).tokenId == t.tokenId
    {
      if t != added {
        assert t in s.tokens;
        assert t.sessionId != sessionId;
        var orig :| orig in s.sessions && orig.sessionId == t.sessionId;
        var i :| 0 <= i < |s.sessions| && s.sessions[i] == orig;
        assert after.sessions[i] == orig;
        assert findPairing(after.sessions, t.sessionId) == orig;
      }
    }
    assert after.tokenIds == s.tokenIds + ProofLib.Filter((set_x: string) => !((set_x in s.tokenIds)), [tokenId]);
    AppendTokenPreservesTokenIds(s, after, added);
    AppendTokenPreservesSingleCollection(s, after, added);
  }
}

lemma expirePairing_ensures(s: PairingState, sessionId: string)
  ensures (inv(s) ==> canExpirePairing(s, sessionId) ==> alwaysSessionIdsAreUniqueAndHumanGated(expirePairing(s, sessionId)))
  ensures (inv(s) ==> canExpirePairing(s, sessionId) ==> alwaysUserCodesAreUnique(expirePairing(s, sessionId)))
  ensures (inv(s) ==> canExpirePairing(s, sessionId) ==> alwaysTokenIdsAreUniqueAndUnexpired(expirePairing(s, sessionId)))
  ensures (inv(s) ==> canExpirePairing(s, sessionId) ==> alwaysSingleCollectionPerSession(expirePairing(s, sessionId)))
  ensures (inv(s) ==> canExpirePairing(s, sessionId) ==> stepClockAndTerminalPairingMonotonic(s, expirePairing(s, sessionId)))
{
  if inv(s) && canExpirePairing(s, sessionId) {
    AllPairingFindSelf(s);
    AllTokensFindSelf(s);
    var after := expirePairing(s, sessionId);
    MapPreservesSessionIds(s, after);
    MapPreservesUserCodes(s, after);
    forall t | t in s.tokens
      ensures findPairing(after.sessions, t.sessionId).status.PairCollected?
      ensures findPairing(after.sessions, t.sessionId).tokenId == t.tokenId
    {
      var orig :| orig in s.sessions && orig.sessionId == t.sessionId;
      var i :| 0 <= i < |s.sessions| && s.sessions[i] == orig;
      assert orig.status.PairCollected?;
      assert orig.sessionId != sessionId;
      assert after.sessions[i] == orig;
      assert findPairing(after.sessions, t.sessionId) == orig;
    }
    KeepTokensUnchangedPreservesTokens(s, after);
  }
}

lemma revokePairing_ensures(s: PairingState, sessionId: string)
  ensures (inv(s) ==> canRevokePairing(s, sessionId) ==> alwaysSessionIdsAreUniqueAndHumanGated(revokePairing(s, sessionId)))
  ensures (inv(s) ==> canRevokePairing(s, sessionId) ==> alwaysUserCodesAreUnique(revokePairing(s, sessionId)))
  ensures (inv(s) ==> canRevokePairing(s, sessionId) ==> alwaysTokenIdsAreUniqueAndUnexpired(revokePairing(s, sessionId)))
  ensures (inv(s) ==> canRevokePairing(s, sessionId) ==> alwaysSingleCollectionPerSession(revokePairing(s, sessionId)))
  ensures (inv(s) ==> canRevokePairing(s, sessionId) ==> stepClockAndTerminalPairingMonotonic(s, revokePairing(s, sessionId)))
{
  if inv(s) && canRevokePairing(s, sessionId) {
    AllPairingFindSelf(s);
    AllTokensFindSelf(s);
    var after := revokePairing(s, sessionId);
    MapPreservesSessionIds(s, after);
    MapPreservesUserCodes(s, after);
    forall t | t in s.tokens
      ensures findPairing(after.sessions, t.sessionId).status.PairCollected?
      ensures findPairing(after.sessions, t.sessionId).tokenId == t.tokenId
    {
      var orig :| orig in s.sessions && orig.sessionId == t.sessionId;
      var i :| 0 <= i < |s.sessions| && s.sessions[i] == orig;
      assert orig.status.PairCollected?;
      assert orig.sessionId != sessionId;
      assert after.sessions[i] == orig;
      assert findPairing(after.sessions, t.sessionId) == orig;
    }
    KeepTokensUnchangedPreservesTokens(s, after);
  }
}

lemma revokeToken_ensures(s: PairingState, tokenId: string)
  ensures (inv(s) ==> canRevokeToken(s, tokenId) ==> alwaysSessionIdsAreUniqueAndHumanGated(revokeToken(s, tokenId)))
  ensures (inv(s) ==> canRevokeToken(s, tokenId) ==> alwaysUserCodesAreUnique(revokeToken(s, tokenId)))
  ensures (inv(s) ==> canRevokeToken(s, tokenId) ==> alwaysTokenIdsAreUniqueAndUnexpired(revokeToken(s, tokenId)))
  ensures (inv(s) ==> canRevokeToken(s, tokenId) ==> alwaysSingleCollectionPerSession(revokeToken(s, tokenId)))
  ensures (inv(s) ==> canRevokeToken(s, tokenId) ==> stepClockAndTerminalPairingMonotonic(s, revokeToken(s, tokenId)))
{
  if inv(s) && canRevokeToken(s, tokenId) {
    AllPairingFindSelf(s);
    AllTokensFindSelf(s);
    var after := revokeToken(s, tokenId);
    MapPreservesTokenIds(s, after);
    MapPreservesSingleCollection(s, after);
  }
}

lemma advanceClock_ensures(s: PairingState, nextClock: int)
  ensures (inv(s) ==> canAdvanceClock(s, nextClock) ==> alwaysSessionIdsAreUniqueAndHumanGated(advanceClock(s, nextClock)))
  ensures (inv(s) ==> canAdvanceClock(s, nextClock) ==> alwaysUserCodesAreUnique(advanceClock(s, nextClock)))
  ensures (inv(s) ==> canAdvanceClock(s, nextClock) ==> alwaysTokenIdsAreUniqueAndUnexpired(advanceClock(s, nextClock)))
  ensures (inv(s) ==> canAdvanceClock(s, nextClock) ==> alwaysSingleCollectionPerSession(advanceClock(s, nextClock)))
  ensures (inv(s) ==> canAdvanceClock(s, nextClock) ==> stepClockAndTerminalPairingMonotonic(s, advanceClock(s, nextClock)))
{
  if inv(s) && canAdvanceClock(s, nextClock) {
    AllPairingFindSelf(s);
    AllTokensFindSelf(s);
    var after := advanceClock(s, nextClock);
    MapPreservesSessionIds(s, after);
    MapPreservesUserCodes(s, after);
    forall i | 0 <= i < |s.tokens|
      ensures findPairing(after.sessions, after.tokens[i].sessionId).status.PairCollected?
      ensures findPairing(after.sessions, after.tokens[i].sessionId).tokenId == after.tokens[i].tokenId
    {
      var orig :| orig in s.sessions && orig.sessionId == s.tokens[i].sessionId;
      var k :| 0 <= k < |s.sessions| && s.sessions[k] == orig;
      assert orig.status.PairCollected?;
      assert after.sessions[k] == orig;
      assert findPairing(after.sessions, s.tokens[i].sessionId) == orig;
    }
    MapPreservesTokenIds(s, after);
    MapPreservesSingleCollection(s, after);
  }
}
