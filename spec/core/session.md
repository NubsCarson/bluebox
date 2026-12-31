# Call Sessions

A session is one conversation between a person and Bluebox's own agent about one phone call. The person says in their own words whom to call and what for. The agent looks up the number, asks when something is missing, and then shows the number and the task. Nothing is dialed until the person says yes to exactly what is shown. Then Bluebox places the call, talks, hangs up and reports what was said.

## Story: Tell Bluebox whom to call, say yes, and get the answer

> As a person with Bluebox on my Mac, I want to say in my own words whom to call and what for, see the number and the task before anything is dialed, and read what was said when the call is over, so that I never make the call myself and nothing is called that I did not say yes to.

### Nothing is called until the person says yes to exactly the number and task shown

The agent proposes a number and a task, and may replace its proposal while the person keeps talking. `confirm` carries the number and the task the person saw, and counts only when they are the ones proposed right now: a yes to an older proposal starts nothing. A proposal always has a number and a task. The call a session starts has the number and the task of that yes, and they never change afterwards. The Mac's own Touch ID or password window still decides whether a real call goes out, as for every other call.

```quint
type SessionStatus = SessionTalking | SessionProposed | SessionCalling | SessionDone

type CallPlan = { destination: str, task: str }

type Session = {
  status: SessionStatus,
  proposed: CallPlan,
  called: CallPlan,
  callId: str
}

pure val noPlan: CallPlan = { destination: "", task: "" }

pure val initial: Session = {
  status: SessionTalking,
  proposed: noPlan,
  called: noPlan,
  callId: ""
}

pure val destinationValues = Set("+14155550101", "+14155550102", "")
pure val taskValues = Set("Move my cleaning to Friday afternoon", "Ask when they open", "")
pure val callIdValues = Set("call-1", "call-2", "")

pure def isOpenForPlans(status: SessionStatus): bool =
  status == SessionTalking or status == SessionProposed

pure def canPropose(s: Session, destination: str, task: str): bool =
  isOpenForPlans(s.status) and destination != "" and task != ""

pure def propose(s: Session, destination: str, task: str): Session =
  { ...s, status: SessionProposed, proposed: { destination: destination, task: task } }

pure def canWithdraw(s: Session): bool = s.status == SessionProposed

pure def withdraw(s: Session): Session =
  { ...s, status: SessionTalking, proposed: noPlan }

pure def canConfirm(s: Session, destination: str, task: str, callId: str): bool =
  s.status == SessionProposed and
  s.proposed.destination == destination and
  s.proposed.task == task and
  callId != ""

pure def confirm(s: Session, destination: str, task: str, callId: str): Session =
  { ...s, status: SessionCalling, called: s.proposed, callId: callId }

pure def hasCall(s: Session): bool = s.callId != ""

pure def alwaysACallHasTheNumberAndTaskOfTheYes(s: Session): bool =
  if (isOpenForPlans(s.status))
    not(hasCall(s)) and s.called == noPlan and
    (s.status == SessionProposed implies (s.proposed.destination != "" and s.proposed.task != ""))
  else
    hasCall(s) and s.called == s.proposed and s.called.destination != "" and s.called.task != ""

pure def stepOnlyAYesStartsACall(before: Session, via: str, after: Session): bool =
  after.callId != before.callId implies (via == "confirm" and after.called == before.proposed)

pure def stepWhatWasCalledNeverChanges(before: Session, after: Session): bool =
  hasCall(before) implies (after.callId == before.callId and after.called == before.called)
```

### A call starts only from a Mac that can speak into it and end it

Bluebox speaks into a call through BlackHole 2ch with its own voices, and it hangs up by letting BlueboxHelper press End. The person must have installed the first, the voices must be running, and the helper must be in place and allowed to press buttons. When one of these is missing, a yes calls nobody and the person reads what is missing. The Setup tab gives the same answer before anybody asks for a call. Whether the iPhone lets this Mac make calls cannot be seen from the Mac, so Setup says that the person has to check it.

```quint
pure def macCanCall(soundDriver: bool, voicesRunning: bool, helperInPlace: bool, helperAllowed: bool): bool =
  soundDriver and voicesRunning and helperInPlace and helperAllowed

pure def lawNoCallStartsThatBlueboxCannotEnd(soundDriver: bool, voicesRunning: bool, helperInPlace: bool, helperAllowed: bool): bool =
  not(helperInPlace and helperAllowed) implies not(macCanCall(soundDriver, voicesRunning, helperInPlace, helperAllowed))

pure def lawNoCallStartsWithoutAVoiceInIt(soundDriver: bool, voicesRunning: bool, helperInPlace: bool, helperAllowed: bool): bool =
  not(soundDriver and voicesRunning) implies not(macCanCall(soundDriver, voicesRunning, helperInPlace, helperAllowed))
```

### A session makes one call, and it is done only when that call is over

Once a session calls, the agent proposes nothing more in it: a second call needs a new session. Bluebox marks the session done after the call has ended and the line is closed, and adds what was said. A session that is done stays done.

```quint
pure def canFinish(s: Session): bool = s.status == SessionCalling

pure def finish(s: Session): Session = { ...s, status: SessionDone }

pure def stepDoneComesOnlyAfterACall(before: Session, via: str, after: Session): bool =
  (after.status == SessionDone and before.status != SessionDone) implies
    (via == "finish" and before.status == SessionCalling)

pure def stepADoneSessionStaysDone(before: Session, after: Session): bool =
  before.status == SessionDone implies after == before

pure def stepACallingSessionTakesNoNewPlan(before: Session, after: Session): bool =
  not(isOpenForPlans(before.status)) implies after.proposed == before.proposed

pure def sometimesACallWasMadeAndIsOver(s: Session): bool =
  s.status == SessionDone and hasCall(s)

pure val eval_witness_sometimesACallWasMadeAndIsOver = (
  ("propose", "+14155550101", "Ask when they open"),
  ("confirm", "+14155550101", "Ask when they open", "call-1"),
  "finish"
)
```
