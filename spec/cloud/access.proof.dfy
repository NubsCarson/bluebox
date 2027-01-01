lemma AddOneStr(xs: seq<string>, v: string)
  ensures forall x :: x in xs + ProofLib.Filter((set_x: string) => !((set_x in xs)), [v]) <==> x in xs || x == v
{
  forall x
    ensures x in xs + ProofLib.Filter((set_x: string) => !((set_x in xs)), [v]) <==> x in xs || x == v
  {
    ProofLib.FilterMember((set_x: string) => !((set_x in xs)), [v], x);
  }
}

lemma askCode_ensures(s: Access, codeId: string, email: string)
  ensures (inv(s) ==> canAskCode(s, codeId, email) ==> alwaysACodeIsTriedAtMostFiveTimes(askCode(s, codeId, email)))
  ensures (inv(s) ==> canAskCode(s, codeId, email) ==> alwaysEveryKeyBelongsToAnAccount(askCode(s, codeId, email)))
  ensures (inv(s) ==> canAskCode(s, codeId, email) ==> stepAUsedOrDeadCodeStaysThatWay(s, askCode(s, codeId, email)))
  ensures (inv(s) ==> canAskCode(s, codeId, email) ==> stepAnAccountOpensOnlyWithACodeAndOpenSignups(s, "askCode", askCode(s, codeId, email)))
  ensures (inv(s) ==> canAskCode(s, codeId, email) ==> stepACopiedKeyNeverBecomesTheOwnMac(s, askCode(s, codeId, email)))
  ensures (inv(s) ==> canAskCode(s, codeId, email) ==> stepAKeyNeverChangesHandsOrComesBack(s, askCode(s, codeId, email)))
{
  if inv(s) && canAskCode(s, codeId, email) {
    var after := askCode(s, codeId, email);
    assert after.codeIds == s.codeIds + ProofLib.Filter((set_x: string) => !((set_x in s.codeIds)), [codeId]);
    AddOneStr(s.codeIds, codeId);
    forall id | id in after.codeIds
      ensures codeOf(after, id) == if id == codeId then SignInCode(email, 0, CodeOpen, s.clock + codeSeconds) else codeOf(s, id)
    {}
  }
}

lemma tryCode_ensures(s: Access, codeId: string, right: bool)
  ensures (inv(s) ==> canTryCode(s, codeId) ==> alwaysACodeIsTriedAtMostFiveTimes(tryCode(s, codeId, right)))
  ensures (inv(s) ==> canTryCode(s, codeId) ==> alwaysEveryKeyBelongsToAnAccount(tryCode(s, codeId, right)))
  ensures (inv(s) ==> canTryCode(s, codeId) ==> stepAUsedOrDeadCodeStaysThatWay(s, tryCode(s, codeId, right)))
  ensures (inv(s) ==> canTryCode(s, codeId) ==> stepAnAccountOpensOnlyWithACodeAndOpenSignups(s, "tryCode", tryCode(s, codeId, right)))
  ensures (inv(s) ==> canTryCode(s, codeId) ==> stepACopiedKeyNeverBecomesTheOwnMac(s, tryCode(s, codeId, right)))
  ensures (inv(s) ==> canTryCode(s, codeId) ==> stepAKeyNeverChangesHandsOrComesBack(s, tryCode(s, codeId, right)))
{
  if inv(s) && canTryCode(s, codeId) {
    var after := tryCode(s, codeId, right);
    if right {
      var email := codeOf(s, codeId).email;
      assert after.accounts == s.accounts + ProofLib.Filter((set_x: string) => !((set_x in s.accounts)), [email]);
      AddOneStr(s.accounts, email);
    }
  }
}

lemma makeKey_ensures(s: Access, keyId: string, kind: KeyKind, account: string)
  ensures (inv(s) ==> canMakeKey(s, keyId, account) ==> alwaysACodeIsTriedAtMostFiveTimes(makeKey(s, keyId, kind, account)))
  ensures (inv(s) ==> canMakeKey(s, keyId, account) ==> alwaysEveryKeyBelongsToAnAccount(makeKey(s, keyId, kind, account)))
  ensures (inv(s) ==> canMakeKey(s, keyId, account) ==> stepAUsedOrDeadCodeStaysThatWay(s, makeKey(s, keyId, kind, account)))
  ensures (inv(s) ==> canMakeKey(s, keyId, account) ==> stepAnAccountOpensOnlyWithACodeAndOpenSignups(s, "makeKey", makeKey(s, keyId, kind, account)))
  ensures (inv(s) ==> canMakeKey(s, keyId, account) ==> stepACopiedKeyNeverBecomesTheOwnMac(s, makeKey(s, keyId, kind, account)))
  ensures (inv(s) ==> canMakeKey(s, keyId, account) ==> stepAKeyNeverChangesHandsOrComesBack(s, makeKey(s, keyId, kind, account)))
{
  if inv(s) && canMakeKey(s, keyId, account) {
    var after := makeKey(s, keyId, kind, account);
    assert after.keyIds == s.keyIds + ProofLib.Filter((set_x: string) => !((set_x in s.keyIds)), [keyId]);
    AddOneStr(s.keyIds, keyId);
  }
}
