lemma AddOneStr(xs: seq<string>, v: string)
  ensures forall x :: x in xs + ProofLib.Filter((set_x: string) => !((set_x in xs)), [v]) <==> x in xs || x == v
{
  forall x
    ensures x in xs + ProofLib.Filter((set_x: string) => !((set_x in xs)), [v]) <==> x in xs || x == v
  {
    ProofLib.FilterMember((set_x: string) => !((set_x in xs)), [v], x);
  }
}

lemma storeSecret_ensures(s: PolicyState, secretId: string, apiKey: string)
  ensures (inv(s) ==> canStoreSecret(s, secretId) ==> alwaysPolicyIdentifiersNonEmpty(storeSecret(s, secretId, apiKey)))
  ensures (inv(s) ==> canStoreSecret(s, secretId) ==> alwaysAuditLogStrictlySequenced(storeSecret(s, secretId, apiKey)))
  ensures (inv(s) ==> canStoreSecret(s, secretId) ==> stepClockNeverRegresses(s, storeSecret(s, secretId, apiKey)))
  ensures (inv(s) ==> canStoreSecret(s, secretId) ==> stepAuditLogIsAppendOnly(s, "storeSecret", storeSecret(s, secretId, apiKey)))
{
  if inv(s) && canStoreSecret(s, secretId) {
    var after := storeSecret(s, secretId, apiKey);
    assert after.configuredSecretIds == s.configuredSecretIds + ProofLib.Filter((set_x: string) => !((set_x in s.configuredSecretIds)), [secretId]);
    AddOneStr(s.configuredSecretIds, secretId);
  }
}

lemma addAllowlistNumber_ensures(s: PolicyState, destination: string, humanConfirmed: bool)
  ensures (inv(s) ==> canAddAllowlistNumber(s, destination, humanConfirmed) ==> alwaysPolicyIdentifiersNonEmpty(addAllowlistNumber(s, destination, humanConfirmed)))
  ensures (inv(s) ==> canAddAllowlistNumber(s, destination, humanConfirmed) ==> alwaysAuditLogStrictlySequenced(addAllowlistNumber(s, destination, humanConfirmed)))
  ensures (inv(s) ==> canAddAllowlistNumber(s, destination, humanConfirmed) ==> stepClockNeverRegresses(s, addAllowlistNumber(s, destination, humanConfirmed)))
  ensures (inv(s) ==> canAddAllowlistNumber(s, destination, humanConfirmed) ==> stepAuditLogIsAppendOnly(s, "addAllowlistNumber", addAllowlistNumber(s, destination, humanConfirmed)))
{
  if inv(s) && canAddAllowlistNumber(s, destination, humanConfirmed) {
    var after := addAllowlistNumber(s, destination, humanConfirmed);
    assert after.allowlist == s.allowlist + ProofLib.Filter((set_x: string) => !((set_x in s.allowlist)), [destination]);
    AddOneStr(s.allowlist, destination);
  }
}

lemma removeAllowlistNumber_ensures(s: PolicyState, destination: string)
  ensures (inv(s) ==> canRemoveAllowlistNumber(s, destination) ==> alwaysPolicyIdentifiersNonEmpty(removeAllowlistNumber(s, destination)))
  ensures (inv(s) ==> canRemoveAllowlistNumber(s, destination) ==> alwaysAuditLogStrictlySequenced(removeAllowlistNumber(s, destination)))
  ensures (inv(s) ==> canRemoveAllowlistNumber(s, destination) ==> stepClockNeverRegresses(s, removeAllowlistNumber(s, destination)))
  ensures (inv(s) ==> canRemoveAllowlistNumber(s, destination) ==> stepAuditLogIsAppendOnly(s, "removeAllowlistNumber", removeAllowlistNumber(s, destination)))
{
  if inv(s) && canRemoveAllowlistNumber(s, destination) {
    var after := removeAllowlistNumber(s, destination);
    var p := (set_x: string) => !((set_x in [destination]));
    assert after.allowlist == ProofLib.Filter(p, s.allowlist);
    forall d | d in after.allowlist
      ensures d in s.allowlist
    {
      ProofLib.FilterMember(p, s.allowlist, d);
    }
  }
}
