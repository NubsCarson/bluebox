lemma allow_ensures(s: LinkState, permission: Permission)
  ensures (inv(s) ==> canAllow(s, permission) ==> alwaysForbiddenPermissionsAreNeverAllowed(allow(s, permission)))
  ensures (inv(s) ==> canAllow(s, permission) ==> alwaysUseStaysInsideTheMonth(allow(s, permission)))
  ensures (inv(s) ==> canAllow(s, permission) ==> alwaysARemovedLinkIsEmpty(allow(s, permission)))
  ensures (inv(s) ==> canAllow(s, permission) ==> stepARemovedLinkStaysRemoved(s, allow(s, permission)))
  ensures (inv(s) ==> canAllow(s, permission) ==> stepOnlyAPersonAddsAnAgent(s, "allow", allow(s, permission)))
  ensures (inv(s) ==> canAllow(s, permission) ==> stepNothingPassesWhileOffline(s, "allow", allow(s, permission)))
  ensures (inv(s) ==> canAllow(s, permission) ==> stepTheMonthNeverGoesBack(s, allow(s, permission)))
  ensures (inv(s) ==> canAllow(s, permission) ==> stepAMonthsUseNeverShrinks(s, allow(s, permission)))
{
  if inv(s) && canAllow(s, permission) {
    var after := allow(s, permission);
    var p := (set_x: Permission) => !((set_x in s.allowed));
    assert after.allowed == s.allowed + ProofLib.Filter(p, [permission]);
    forall x | x in after.allowed
      ensures !neverPasses(x)
    {
      ProofLib.FilterMember(p, [permission], x);
    }
  }
}

lemma disallow_ensures(s: LinkState, permission: Permission)
  ensures (inv(s) ==> canDisallow(s, permission) ==> alwaysForbiddenPermissionsAreNeverAllowed(disallow(s, permission)))
  ensures (inv(s) ==> canDisallow(s, permission) ==> alwaysUseStaysInsideTheMonth(disallow(s, permission)))
  ensures (inv(s) ==> canDisallow(s, permission) ==> alwaysARemovedLinkIsEmpty(disallow(s, permission)))
  ensures (inv(s) ==> canDisallow(s, permission) ==> stepARemovedLinkStaysRemoved(s, disallow(s, permission)))
  ensures (inv(s) ==> canDisallow(s, permission) ==> stepOnlyAPersonAddsAnAgent(s, "disallow", disallow(s, permission)))
  ensures (inv(s) ==> canDisallow(s, permission) ==> stepNothingPassesWhileOffline(s, "disallow", disallow(s, permission)))
  ensures (inv(s) ==> canDisallow(s, permission) ==> stepTheMonthNeverGoesBack(s, disallow(s, permission)))
  ensures (inv(s) ==> canDisallow(s, permission) ==> stepAMonthsUseNeverShrinks(s, disallow(s, permission)))
{
  if inv(s) && canDisallow(s, permission) {
    var after := disallow(s, permission);
    var p := (set_x: Permission) => !((set_x in [permission]));
    assert after.allowed == ProofLib.Filter(p, s.allowed);
    forall x | x in after.allowed
      ensures !neverPasses(x)
    {
      ProofLib.FilterMember(p, s.allowed, x);
    }
  }
}

lemma removeAgent_ensures(s: LinkState, agentId: string)
  ensures (inv(s) ==> canRemoveAgent(s, agentId) ==> alwaysForbiddenPermissionsAreNeverAllowed(removeAgent(s, agentId)))
  ensures (inv(s) ==> canRemoveAgent(s, agentId) ==> alwaysUseStaysInsideTheMonth(removeAgent(s, agentId)))
  ensures (inv(s) ==> canRemoveAgent(s, agentId) ==> alwaysARemovedLinkIsEmpty(removeAgent(s, agentId)))
  ensures (inv(s) ==> canRemoveAgent(s, agentId) ==> stepARemovedLinkStaysRemoved(s, removeAgent(s, agentId)))
  ensures (inv(s) ==> canRemoveAgent(s, agentId) ==> stepOnlyAPersonAddsAnAgent(s, "removeAgent", removeAgent(s, agentId)))
  ensures (inv(s) ==> canRemoveAgent(s, agentId) ==> stepNothingPassesWhileOffline(s, "removeAgent", removeAgent(s, agentId)))
  ensures (inv(s) ==> canRemoveAgent(s, agentId) ==> stepTheMonthNeverGoesBack(s, removeAgent(s, agentId)))
  ensures (inv(s) ==> canRemoveAgent(s, agentId) ==> stepAMonthsUseNeverShrinks(s, removeAgent(s, agentId)))
{
  if inv(s) && canRemoveAgent(s, agentId) {
    var after := removeAgent(s, agentId);
    var p := (set_x: string) => !((set_x in [agentId]));
    assert after.agents == ProofLib.Filter(p, s.agents);
    forall a | a in after.agents
      ensures a in s.agents
    {
      ProofLib.FilterMember(p, s.agents, a);
    }
  }
}
