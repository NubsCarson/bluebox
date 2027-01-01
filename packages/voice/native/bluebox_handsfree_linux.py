#!/usr/bin/env python3
# spec/call/index.md, "Story: Prepare calls idempotently and enforce an exclusive CoreAudio route lease"
import argparse
import base64
import binascii
import collections
import json
import os
import queue
import re
import shutil
import signal
import subprocess
import sys
import threading
import time

SERVICE = "org.pipewire.Telephony"
ROOT = "/org/pipewire/Telephony"
AG_IFACE = "org.pipewire.Telephony.AudioGateway1"
TRANSPORT_IFACE = "org.pipewire.Telephony.AudioGatewayTransport1"
CALL_IFACE = "org.pipewire.Telephony.Call1"
MANAGER_IFACE = "org.freedesktop.DBus.ObjectManager"
GATEWAY_UUID = "0000111f"
UNIT_UUID = "0000111e"
RATE = 16000
FRAME_BYTES = RATE * 2 * 20 // 1000
QUEUE_LIMIT_FRAMES = 50 * 30
PLAY_LEAD_SECONDS = 0.06
RESYNC_SECONDS = 5.0
RESYNC_WITHOUT_MONITOR_SECONDS = 1.0
NODE_GRACE_SECONDS = 1.5
ACTIVATE_AFTER_SECONDS = 3.0
SILENT_AFTER_SECONDS = 12.0
START_SECONDS = 15.0
GATEWAY_LEAST_SECONDS = 2.0
LIST_SECONDS = 4.5
LIST_TOOL_SECONDS = 2.0
STREAM_TRIES = 5
STREAM_PAUSE_SECONDS = 3.0
CLAIM_SECONDS = 20.0
DIAL_SECONDS = 20.0
LOOK_SECONDS = 3.0
STOP_LOOK_SECONDS = 1.0
STOP_HANGUP_SECONDS = 2.0
ACTIVATE_SECONDS = 2.0
LOST_MESSAGE = "The phone's calls are no longer shown to this computer, so Bluebox cannot tell whether its call ended. Look at the phone and end the call there if it is still up."
UNSURE_MESSAGE = "The phone did not say whether it started the call. Look at the phone."
UNCONFIRMED_MESSAGE = "The phone did not confirm that the call ended. End the call on the phone."
OUT_PCM_LIMIT = 100
OUT_DRAIN_SECONDS = 1.0
STOP_SIGNALS = (signal.SIGTERM, signal.SIGINT, signal.SIGHUP)
PLACED_STATES = ("dialing", "alerting", "active", "held")
ADDRESS = re.compile(r"^[0-9A-Fa-f]{2}(:[0-9A-Fa-f]{2}){5}$")
DIALABLE = re.compile(r"^[0-9+*#,ABCD]{1,80}$")
ANSI = re.compile(r"\x1b\[[0-9;?]*[A-Za-z]|[\x01\x02]")
VERSION = re.compile(r"(\d+)\.(\d+)(?:\.(\d+))?")
RUN_TOOLS = ("bluetoothctl", "busctl", "pw-dump", "pw-record", "pw-play")
FRAGMENT_NAME = "50-bluebox-handsfree.conf"
FRAGMENT_ROLES = """monitor.bluez.properties = {
  bluez5.roles = [ a2dp_sink a2dp_source bap_sink bap_source hfp_hf hfp_ag ]
  bluez5.hfphsp-backend = "native"
  bluez5.enable-msbc = true
}
monitor.bluez.rules = [
  {
    matches = [
      {
        api.bluez5.profile = "headset-audio-gateway"
      }
    ]
    actions = {
      update-props = {
        node.autoconnect = false
      }
    }
  }
]
"""
FRAGMENT_SEAT = """wireplumber.profiles = {
  main = {
    monitor.bluez.seat-monitoring = disabled
  }
}
"""
CLASS_COMMAND = (
    "sudo sed -i 's/^#\\?Class *=.*/Class = 0x200408/' /etc/bluetooth/main.conf"
    " && sudo systemctl restart bluetooth"
)


def log(text):
    try:
        sys.stderr.write("[bluebox-handsfree] " + str(text) + "\n")
        sys.stderr.flush()
    except (OSError, ValueError):
        pass


def tool(args, limit=10.0):
    if limit <= 0.05:
        return 124, "", args[0] + " was not asked, because the time for this was used up"
    try:
        done = subprocess.run(
            args,
            stdin=subprocess.DEVNULL,
            stdout=subprocess.PIPE,
            stderr=subprocess.PIPE,
            timeout=limit,
            check=False,
        )
    except FileNotFoundError:
        return 127, "", args[0] + " is not installed"
    except subprocess.TimeoutExpired:
        return 124, "", args[0] + " gave no answer in " + str(round(limit, 1)) + " seconds"
    except OSError as failure:
        return 126, "", str(failure)
    return (
        done.returncode,
        ANSI.sub("", done.stdout.decode("utf-8", "replace")),
        ANSI.sub("", done.stderr.decode("utf-8", "replace")),
    )


def missing_tools(names):
    return [name for name in names if shutil.which(name) is None]


def last_line(text):
    lines = [line.strip() for line in text.splitlines() if line.strip()]
    return lines[-1] if lines else ""


def fields(text):
    found = {}
    uuids = []
    for line in text.splitlines():
        key, colon, value = line.strip().partition(":")
        if not colon:
            continue
        key = key.strip().lower()
        value = value.strip()
        if key == "uuid":
            uuids.append(value.lower())
        elif key not in found:
            found[key] = value
    found["uuids"] = uuids
    return found


def offers(info, uuid):
    return any(uuid in entry for entry in info.get("uuids", []))


class Budget:
    def __init__(self, seconds, most):
        self.until = time.monotonic() + seconds
        self.most = most

    def left(self):
        return max(0.0, min(self.most, self.until - time.monotonic()))


class NoBudget:
    def left(self):
        return 10.0


def adapter_state(budget=NoBudget()):
    if shutil.which("bluetoothctl") is None:
        return "missing", {}, False
    code, out, _ = tool(["bluetoothctl", "show"], budget.left())
    info = fields(out)
    if code != 0 or "powered" not in info:
        return "missing", info, code == 124
    return ("on" if info["powered"].lower() == "yes" else "off"), info, False


def device_lines(text):
    found = []
    for line in text.splitlines():
        parts = line.strip().split(None, 2)
        if len(parts) >= 2 and parts[0] == "Device" and ADDRESS.match(parts[1]):
            found.append((parts[1].upper(), parts[2].strip() if len(parts) > 2 else ""))
    return found


def phone_info(address, budget=NoBudget()):
    code, out, _ = tool(["bluetoothctl", "info", address], budget.left())
    return fields(out) if code == 0 else None


def paired_phones(budget=NoBudget()):
    code, out, _ = tool(["bluetoothctl", "devices", "Paired"], budget.left())
    listed = device_lines(out) if code == 0 else []
    filtered = code == 0
    if not listed:
        code, out, _ = tool(["bluetoothctl", "devices"], budget.left())
        listed = device_lines(out) if code == 0 else []
        filtered = False
    phones = []
    for address, shown in listed:
        if budget.left() <= 0.05:
            break
        info = phone_info(address, budget)
        if info is None or not offers(info, GATEWAY_UUID):
            continue
        if not filtered and info.get("paired", "").lower() != "yes":
            continue
        phones.append(
            {
                "address": address,
                "name": info.get("alias") or info.get("name") or shown or address,
                "connected": info.get("connected", "").lower() == "yes",
            }
        )
    return phones


def read_dump(limit=8.0):
    code, out, err = tool(["pw-dump"], limit)
    if code != 0:
        return None, last_line(err)
    try:
        dump = json.loads(out)
    except ValueError:
        return None, "pw-dump did not print JSON"
    return (dump if isinstance(dump, list) else None), ""


def parse_version(text):
    match = VERSION.search(str(text))
    if match is None:
        return None
    return int(match.group(1)), int(match.group(2)), int(match.group(3) or 0)


def node_props(entry):
    if not isinstance(entry, dict):
        return {}
    info = entry.get("info")
    props = info.get("props") if isinstance(info, dict) else None
    return props if isinstance(props, dict) else {}


def pipewire_version(dump):
    for entry in dump or []:
        if isinstance(entry, dict) and str(entry.get("type", "")).endswith(":Core"):
            info = entry.get("info")
            found = parse_version(info.get("version", "")) if isinstance(info, dict) else None
            if found is not None:
                return found
    return None


def wireplumber_runs(dump, budget=NoBudget()):
    for entry in dump or []:
        if isinstance(entry, dict) and str(entry.get("type", "")).endswith(":Client"):
            if "wireplumber" in str(node_props(entry).get("application.name", "")).lower():
                return True
    if shutil.which("systemctl") is None:
        return False
    code, out, _ = tool(["systemctl", "--user", "is-active", "wireplumber"], budget.left())
    return code == 0 and out.strip() == "active"


def unwrap(value):
    if isinstance(value, dict):
        if set(value.keys()) == {"type", "data"} and isinstance(value["type"], str):
            return unwrap(value["data"])
        return {str(key): unwrap(inner) for key, inner in value.items()}
    if isinstance(value, list):
        return [unwrap(inner) for inner in value]
    return value


def as_mapping(value):
    if isinstance(value, dict):
        return value
    found = {}
    if isinstance(value, list):
        for item in value:
            if isinstance(item, list) and len(item) == 2 and isinstance(item[0], str):
                found[item[0]] = item[1]
            elif isinstance(item, dict):
                found.update(item)
    return found


def as_interfaces(value):
    return {name: as_mapping(props) for name, props in as_mapping(value).items()}


def collect_objects(value, found):
    if isinstance(value, dict):
        paths = [key for key in value if key.startswith("/")]
        if paths:
            for key in paths:
                found.setdefault(key, {}).update(as_interfaces(value[key]))
            return
        for inner in value.values():
            collect_objects(inner, found)
    elif isinstance(value, list):
        if (
            len(value) == 2
            and isinstance(value[0], str)
            and value[0].startswith("/")
            and isinstance(value[1], (dict, list))
        ):
            found.setdefault(value[0], {}).update(as_interfaces(value[1]))
            return
        for inner in value:
            collect_objects(inner, found)


def parse_json(text):
    try:
        return json.loads(text)
    except ValueError:
        return None


def busctl(args, limit=8.0, grace=2.0, reply=True):
    head = ["busctl", "--user", "--json=short", "--timeout=" + str(max(1, int(limit)))]
    return tool(head + ([] if reply else ["--expect-reply=no"]) + args, limit + grace)


def telephony_present(limit=8.0, grace=2.0):
    code, out, _ = busctl(
        ["call", "org.freedesktop.DBus", "/org/freedesktop/DBus", "org.freedesktop.DBus", "NameHasOwner", "s", SERVICE],
        limit,
        grace,
    )
    answer = unwrap(parse_json(out)) if code == 0 else None
    while isinstance(answer, list) and len(answer) == 1:
        answer = answer[0]
    return answer is True


def name_is_gone(text):
    low = text.lower()
    return any(mark in low for mark in ("serviceunknown", "not provided", "namehasnoowner", "no such name", "unknownobject", "unknown object"))


def managed_objects(path, limit):
    code, out, err = busctl(["call", SERVICE, path, MANAGER_IFACE, "GetManagedObjects"], limit)
    if code != 0:
        return None, name_is_gone(err + out)
    found = {}
    collect_objects(unwrap(parse_json(out)), found)
    return found, False


def call_of(interfaces):
    props = interfaces.get(CALL_IFACE)
    if props is None:
        return None
    return {
        "state": str(props.get("State", "")).lower(),
        "number": str(props.get("LineIdentification", "") or ""),
    }


OTHER_DEVICE = "other device"


def call_nodes(dump, address, audio_device):
    token = address.replace(":", "_").lower()
    wanted = (audio_device or "").lower()
    found = {}
    of_phone = set()
    for entry in dump or []:
        if not isinstance(entry, dict) or not str(entry.get("type", "")).endswith(":Node"):
            continue
        props = node_props(entry)
        name = str(props.get("node.name", ""))
        side = "in" if name.startswith("bluez_input.") else "out" if name.startswith("bluez_output.") else ""
        if not side or "audio-gateway" not in str(props.get("api.bluez5.profile", "")):
            continue
        if str(props.get("api.bluez5.address", "")).lower() != address.lower() and token not in name.lower():
            continue
        of_phone.add(side)
        if wanted:
            labels = [name, str(props.get("node.description", "")), str(props.get("node.nick", ""))]
            if not any(wanted in label.lower() for label in labels):
                continue
        found[side] = (name, entry.get("id"))
    if "in" in found and "out" in found:
        return found["in"], found["out"]
    return OTHER_DEVICE if wanted and len(of_phone) == 2 else None


BOTH_CONTROLS = ("bluetooth", "adb")


def print_list(adapter, phones, problems, stops):
    blocks = [{"message": message, "control": control} for message, controls in stops for control in controls]
    sys.stdout.write(json.dumps({"adapter": adapter, "phones": phones, "problems": problems, "sounds": [], "blocks": blocks}) + "\n")
    return 0


def list_command():
    problems = []
    stops = []

    def stop(message, controls=BOTH_CONTROLS):
        problems.append(message)
        stops.append((message, controls))

    absent = missing_tools(RUN_TOOLS)
    for name in absent:
        stop("The tool " + name + " is not installed on this computer. Calls through a paired phone need it.")
    budget = Budget(LIST_SECONDS, LIST_TOOL_SECONDS)
    adapter, shown, silent = adapter_state(budget)
    phones = []
    if adapter == "missing":
        if silent:
            problems.append("The Bluetooth service does not answer. Start it with: sudo systemctl start bluetooth")
        elif "bluetoothctl" not in absent:
            problems.append("This computer has no Bluetooth adapter that BlueZ can use.")
    else:
        if adapter == "off":
            problems.append("Bluetooth is switched off on this computer. Switch it on to reach the phone.")
        phones = paired_phones(budget)
        if not phones:
            problems.append(
                "No paired phone offers its calls over Bluetooth. Pair the phone with this computer and allow phone calls for it."
            )
        if adapter == "on" and not offers(shown, UNIT_UUID):
            stop(
                "This computer does not offer itself to phones as a hands-free unit. Switch that on in WirePlumber, once, with: python3 "
                + os.path.abspath(__file__)
                + " setup"
            )
    if budget.left() <= 0.05:
        problems.append("Looking at this computer took too long, so its sound system was not checked. Press Refresh to look again.")
        return print_list(adapter, phones, problems, stops)
    if "pw-dump" not in absent:
        dump, _ = read_dump(budget.left())
        if dump is None:
            stop("PipeWire is not running for this user, so the sound of a call cannot reach this computer.")
        else:
            version = pipewire_version(dump)
            if version is not None and version < (1, 4, 0):
                stop(
                    "PipeWire "
                    + ".".join(str(part) for part in version)
                    + " is older than 1.4, so this computer cannot dial through the phone. An Android phone can still be dialed with adb control.",
                    ("bluetooth",),
                )
            if not wireplumber_runs(dump, budget):
                stop("WirePlumber is not running, so no phone can connect its calls to this computer.")
    if "busctl" not in absent and budget.left() > 0.05 and not telephony_present(budget.left(), 0.3):
        stop(
            "The PipeWire telephony service org.pipewire.Telephony is not on the session bus, so this computer cannot dial, answer or hang up through the phone.",
            ("bluetooth",),
        )
    return print_list(adapter, phones, problems, stops)


def has_graphical_seat():
    if os.environ.get("DISPLAY") or os.environ.get("WAYLAND_DISPLAY"):
        return True
    return os.environ.get("XDG_SESSION_TYPE", "").lower() in ("x11", "wayland", "mir")


def setup_command():
    problems = []
    changed = False
    base = os.environ.get("XDG_CONFIG_HOME") or os.path.join(os.path.expanduser("~"), ".config")
    folder = os.path.join(base, "wireplumber", "wireplumber.conf.d")
    target = os.path.join(folder, FRAGMENT_NAME)
    wanted = FRAGMENT_ROLES + ("" if has_graphical_seat() else "\n" + FRAGMENT_SEAT)
    try:
        with open(target, "r", encoding="utf-8") as existing:
            current = existing.read()
    except OSError:
        current = None
    if current != wanted:
        try:
            os.makedirs(folder, exist_ok=True)
            with open(target + ".new", "w", encoding="utf-8") as fresh:
                fresh.write(wanted)
            os.replace(target + ".new", target)
            changed = True
        except OSError as failure:
            problems.append("The WirePlumber setting could not be written to " + target + ": " + str(failure) + ".")
    if shutil.which("wireplumber") is not None:
        code, out, err = tool(["wireplumber", "--version"])
        version = parse_version(out + err) if code == 0 else None
        if version is not None and version < (0, 5, 0):
            problems.append(
                "WirePlumber "
                + ".".join(str(part) for part in version)
                + " is older than 0.5 and does not read this setting. Update WirePlumber to 0.5 or later."
            )
    adapter, shown, _ = adapter_state()
    if not problems and (changed or (adapter == "on" and not offers(shown, UNIT_UUID))):
        if shutil.which("systemctl") is None:
            problems.append("WirePlumber could not be restarted because systemctl is not installed. Restart WirePlumber yourself.")
        else:
            code, _, err = tool(["systemctl", "--user", "restart", "wireplumber"], 30.0)
            if code != 0:
                problems.append(
                    "WirePlumber did not restart: "
                    + (last_line(err) or "systemctl failed")
                    + ". Run: systemctl --user restart wireplumber"
                )
    kind = parse_class(shown.get("class", ""))
    if kind and (kind >> 8) & 0x1F != 0x04:
        problems.append(
            "This computer tells phones that it is a computer and not a hands-free unit. If the phone shows no switch for phone calls on this computer, set the device class as root, then forget the computer on the phone and pair again: "
            + CLASS_COMMAND
        )
    sys.stdout.write(json.dumps({"changed": changed, "problems": problems}) + "\n")
    return 0


def parse_class(text):
    match = re.search(r"0x[0-9a-fA-F]+", text)
    return int(match.group(0), 16) if match else None


class Playout:
    def __init__(self, report):
        self.report = report
        self.frames = collections.deque()
        self.partial = b""
        self.proc = None
        self.closed = False
        self.wake = threading.Condition()

    def feed(self, data):
        with self.wake:
            if self.proc is None:
                return
            data = self.partial + data
            whole = len(data) - len(data) % FRAME_BYTES
            for start in range(0, whole, FRAME_BYTES):
                self.frames.append(data[start : start + FRAME_BYTES])
            self.partial = data[whole:]
            while len(self.frames) > QUEUE_LIMIT_FRAMES:
                self.frames.popleft()
            self.wake.notify_all()

    def flush(self):
        with self.wake:
            self.frames.clear()
            self.partial = b""

    def attach(self, proc):
        with self.wake:
            self.proc = proc
            self.frames.clear()
            self.partial = b""
            self.wake.notify_all()

    def close(self):
        with self.wake:
            self.closed = True
            self.proc = None
            self.wake.notify_all()

    def run(self):
        played_until = 0.0
        while True:
            with self.wake:
                while not self.closed and (self.proc is None or not self.frames):
                    self.wake.wait()
                if self.closed:
                    return
                frame = self.frames.popleft()
                proc = self.proc
            now = time.monotonic()
            if played_until < now:
                played_until = now
            try:
                proc.stdin.write(frame)
                proc.stdin.flush()
            except (OSError, ValueError):
                with self.wake:
                    if self.proc is proc:
                        self.proc = None
                self.report(proc)
                continue
            played_until += FRAME_BYTES / (RATE * 2.0)
            ahead = played_until - time.monotonic() - PLAY_LEAD_SECONDS
            if ahead > 0:
                time.sleep(ahead)


class Bridge:
    def __init__(self, address, audio_device, control):
        self.address = address.upper()
        self.audio_device = audio_device
        self.control = control
        self.name = self.address
        self.events = queue.SimpleQueue()
        self.out_wake = threading.Condition()
        self.out_lines = collections.deque()
        self.out_pcm = 0
        self.out_writing = False
        self.out_broken = False
        self.gateway = None
        self.calls = {}
        self.reported = None
        self.last_number = ""
        self.own = set()
        self.foreign = set()
        self.claim_until = 0.0
        self.claim_dial = False
        self.dialed_paths = set()
        self.dial_pending = False
        self.dial_abandoned = False
        self.lost = False
        self.ended_some = False
        self.sound_latched = False
        self.device_told = False
        self.dialed = ""
        self.active_since = None
        self.activate_tried = False
        self.silence_told = False
        self.telephony_told = False
        self.monitor = None
        self.monitor_alive = False
        self.next_resync = 0.0
        self.next_link_check = 0.0
        self.recorder = None
        self.player = None
        self.audio_open = False
        self.node_ids = None
        self.nodes_missing_since = None
        self.streams_since = 0.0
        self.quick_ends = 0
        self.busy = threading.Event()
        self.stopping = threading.Event()
        self.playout = Playout(lambda proc: self.events.put(("player_exit", proc)))

    def emit(self, message):
        line = json.dumps(message, separators=(",", ":")) + "\n"
        sound = message.get("event") == "pcm"
        with self.out_wake:
            if self.out_broken or (sound and self.out_pcm >= OUT_PCM_LIMIT):
                return
            if sound:
                self.out_pcm += 1
            self.out_lines.append(line)
            self.out_wake.notify_all()

    def write_out(self):
        while True:
            with self.out_wake:
                self.out_writing = False
                self.out_wake.notify_all()
                while not self.out_lines and not self.out_broken:
                    self.out_wake.wait()
                if self.out_broken:
                    return
                text = "".join(self.out_lines)
                self.out_lines.clear()
                self.out_pcm = 0
                self.out_writing = True
            try:
                sys.stdout.write(text)
                sys.stdout.flush()
            except (OSError, ValueError):
                with self.out_wake:
                    self.out_broken = True
                    self.out_writing = False
                    self.out_lines.clear()
                    self.out_wake.notify_all()
                self.events.put(("eof", None))
                return

    def drain_out(self):
        until = time.monotonic() + OUT_DRAIN_SECONDS
        with self.out_wake:
            while (self.out_lines or self.out_writing) and not self.out_broken:
                left = until - time.monotonic()
                if left <= 0:
                    break
                self.out_wake.wait(left)
            self.out_broken = True
            self.out_wake.notify_all()

    def problem(self, message, fatal=False):
        log(message)
        self.emit({"event": "error", "message": message, "fatal": fatal})

    def fatal(self, message):
        self.problem(message, True)
        self.shutdown(1)

    def on_signal(self, number, _frame):
        self.stopping.set()
        self.events.put(("signal", number))

    def connected(self):
        info = phone_info(self.address)
        if info is None:
            return None
        if info.get("alias") or info.get("name"):
            self.name = info.get("alias") or info.get("name")
        return info.get("connected", "").lower() == "yes"

    def start(self):
        absent = missing_tools(RUN_TOOLS)
        if absent:
            self.fatal(
                "This computer lacks "
                + ", ".join(absent)
                + ", which a call through a paired phone needs. Install BlueZ, systemd and PipeWire tools."
            )
        linked = self.connected()
        if linked is None:
            self.fatal("The phone " + self.address + " is not paired with this computer. Pair it in the Bluetooth settings first.")
        deadline = time.monotonic() + START_SECONDS
        if not linked:
            code, out, err = tool(["bluetoothctl", "connect", self.address], START_SECONDS - 5.0)
            log("bluetoothctl connect: " + (last_line(out) or last_line(err) or str(code)))
            waited = min(deadline, time.monotonic() + 6.0)
            linked = self.connected()
            while not linked and time.monotonic() < waited and not self.stopping.is_set():
                time.sleep(0.5)
                linked = self.connected()
        if self.stopping.is_set():
            self.shutdown(0)
        if not linked:
            self.fatal(
                "The phone "
                + self.name
                + " did not connect over Bluetooth. Keep it near this computer with Bluetooth switched on, then try again."
            )
        self.resync()
        if self.control == "bluetooth":
            waited = max(deadline, time.monotonic() + GATEWAY_LEAST_SECONDS)
            while self.gateway is None and time.monotonic() < waited and not self.stopping.is_set():
                time.sleep(0.5)
                self.resync()
            if self.stopping.is_set():
                self.shutdown(0)
        self.emit(
            {
                "event": "ready",
                "phone": {"address": self.address, "name": self.name},
                "canDial": self.control == "bluetooth" and self.gateway is not None,
                "rate": RATE,
            }
        )
        if self.control == "bluetooth" and self.gateway is None:
            self.tell_no_telephony()
        self.publish()
        self.start_monitor()
        for work in (self.read_commands, self.watch_nodes, self.playout.run):
            threading.Thread(target=work, daemon=True).start()

    def tell_no_telephony(self):
        if self.telephony_told:
            return
        self.telephony_told = True
        self.problem(
            "The phone is connected, but PipeWire does not offer its calls on org.pipewire.Telephony, so this computer cannot dial, answer or hang up. This needs PipeWire 1.4 or later with the hands-free setup done; an Android phone can be dialed with adb control."
        )

    def start_monitor(self):
        try:
            self.monitor = subprocess.Popen(
                ["busctl", "--user", "--json=short", "monitor", SERVICE],
                stdin=subprocess.DEVNULL,
                stdout=subprocess.PIPE,
                stderr=subprocess.DEVNULL,
            )
        except OSError as failure:
            log("busctl monitor did not start: " + str(failure))
            return
        self.monitor_alive = True
        threading.Thread(target=self.read_monitor, args=(self.monitor,), daemon=True).start()

    def read_monitor(self, proc):
        try:
            for raw in proc.stdout:
                self.events.put(("monitor", raw.decode("utf-8", "replace")))
        except (OSError, ValueError):
            pass
        self.events.put(("monitor_exit", proc))

    def read_commands(self):
        source = sys.stdin.buffer
        while True:
            try:
                raw = source.readline()
            except (OSError, ValueError):
                raw = b""
            if not raw:
                self.events.put(("eof", None))
                return
            text = raw.decode("utf-8", "replace").strip()
            if not text:
                continue
            command = parse_json(text)
            name = command.get("cmd") if isinstance(command, dict) else None
            if name == "pcm":
                try:
                    self.playout.feed(base64.b64decode(str(command.get("data", "")), validate=False))
                except (binascii.Error, ValueError):
                    log("a pcm command did not hold base64")
            elif name == "flush":
                self.playout.flush()
            elif isinstance(name, str):
                self.events.put(("command", command))
            else:
                self.events.put(("unreadable", text[:200]))

    def watch_nodes(self):
        while not self.stopping.is_set():
            dump, _ = read_dump()
            self.events.put(("nodes", call_nodes(dump, self.address, self.audio_device)))
            time.sleep(0.4 if self.busy.is_set() else 1.0)

    def read_recorder(self, proc):
        try:
            while True:
                frame = proc.stdout.read(FRAME_BYTES)
                if not frame:
                    break
                if len(frame) % 2:
                    frame = frame[:-1]
                if frame and self.recorder is proc and self.audio_open:
                    self.emit({"event": "pcm", "data": base64.b64encode(frame).decode("ascii")})
        except (OSError, ValueError):
            pass
        self.events.put(("recorder_exit", proc))

    def resync(self):
        now = time.monotonic()
        self.next_resync = now + (RESYNC_SECONDS if self.monitor_alive else RESYNC_WITHOUT_MONITOR_SECONDS)
        limit = STOP_LOOK_SECONDS if self.stopping.is_set() else LOOK_SECONDS
        objects, gone = managed_objects(ROOT, limit)
        if objects is None:
            if gone:
                self.gateway = None
                self.calls = {}
            return False
        gateway = None
        for path, interfaces in objects.items():
            props = interfaces.get(AG_IFACE)
            if props is not None and str(props.get("Address", "")).upper() == self.address:
                gateway = path
        self.gateway = gateway
        if gateway is None:
            self.calls = {}
            return False
        nested, gone = managed_objects(gateway, limit)
        if nested is None:
            if gone:
                self.calls = {}
            return False
        objects.update(nested)
        calls = {}
        for path, interfaces in objects.items():
            found = call_of(interfaces) if path.startswith(gateway + "/") else None
            if found is not None:
                calls[path] = found
        self.calls = calls
        return True

    def soon(self, seconds=0.4):
        self.next_resync = min(self.next_resync, time.monotonic() + seconds)

    def on_monitor(self, line):
        message = parse_json(line)
        if not isinstance(message, dict):
            if line.strip():
                log("monitor printed a line that is not a JSON object: " + line.strip()[:200])
            return
        if message.get("type") != "signal":
            return
        path = str(message.get("path", ""))
        if path != ROOT and not path.startswith(ROOT + "/"):
            return
        member = str(message.get("member", ""))
        interface = str(message.get("interface", ""))
        if interface.startswith("org.ofono."):
            return
        body = unwrap(message.get("payload"))
        if not isinstance(body, list):
            body = [body]
        understood = False
        if member == "InterfacesAdded" and len(body) >= 2 and isinstance(body[0], str):
            interfaces = as_interfaces(body[1])
            found = call_of(interfaces)
            if found is not None:
                if self.gateway is not None and body[0].startswith(self.gateway + "/"):
                    self.calls[body[0]] = found
                    understood = True
                elif self.gateway is None:
                    self.soon(0.0)
                    return
                else:
                    understood = True
            elif AG_IFACE in interfaces:
                self.soon(0.0)
                return
        elif member == "InterfacesRemoved" and len(body) >= 1 and isinstance(body[0], str):
            understood = True
            if body[0] == self.gateway:
                self.gateway = None
                self.calls = {}
                self.next_link_check = 0.0
            else:
                self.calls.pop(body[0], None)
        elif member == "PropertiesChanged" and len(body) >= 2 and isinstance(body[0], str):
            changed = as_mapping(body[1])
            understood = True
            if body[0] == CALL_IFACE:
                known = self.calls.get(path)
                if known is None:
                    self.soon(0.0)
                    return
                if "State" in changed:
                    known["state"] = str(changed["State"]).lower()
                if "LineIdentification" in changed:
                    known["number"] = str(changed["LineIdentification"] or "")
            elif body[0] == TRANSPORT_IFACE:
                log("phone sound transport: " + json.dumps(changed)[:200])
        if not understood:
            log("monitor message not understood: " + line.strip()[:300])
            self.soon(0.0)
            return
        if self.monitor_alive:
            self.next_resync = time.monotonic() + RESYNC_SECONDS
        self.publish()

    def live_calls(self):
        shape = {
            "active": "active",
            "held": "active",
            "dialing": "dialing",
            "alerting": "alerting",
            "incoming": "incoming",
            "waiting": "incoming",
        }
        rank = {"active": 0, "alerting": 1, "dialing": 2, "incoming": 3}
        live = [(shape[call["state"]], path, call) for path, call in self.calls.items() if call["state"] in shape]
        live.sort(key=lambda entry: (rank[entry[0]], entry[1]))
        return live

    def claiming(self):
        return time.monotonic() < self.claim_until

    def claim(self, dial):
        self.claim_until = time.monotonic() + CLAIM_SECONDS
        self.claim_dial = dial

    def take(self, paths):
        self.own.update(paths)
        self.foreign.difference_update(paths)
        self.claim_until = 0.0
        self.claim_dial = False
        if self.reported is None:
            self.last_number = ""

    def sort_calls(self):
        self.own.intersection_update(self.calls)
        self.foreign.intersection_update(self.calls)
        self.dialed_paths.intersection_update(self.calls)
        for path in sorted(self.calls):
            if path in self.own or path in self.foreign:
                continue
            if self.claiming() and self.calls[path]["state"] in PLACED_STATES:
                if self.claim_dial:
                    self.dialed_paths.add(path)
                self.take([path])
            elif not self.dial_pending:
                self.foreign.add(path)

    def forget_call(self):
        self.reported = None
        self.active_since = None
        self.dialed = ""

    def publish(self, ended_here=False):
        had = bool(self.own)
        self.sort_calls()
        if had and not self.own and not ended_here and not self.resync():
            if not self.stopping.is_set():
                self.fatal(LOST_MESSAGE)
            self.lost = True
            self.forget_call()
        if had and not self.own:
            self.sort_calls()
        shown = self.own or self.foreign
        live = [entry for entry in self.live_calls() if entry[1] in shown]
        if not live or (had and not self.own):
            if self.reported is not None:
                self.forget_call()
                self.say_call("ended", self.last_number)
        if not live:
            self.set_busy()
            return
        state, path, call = live[0]
        if self.reported is None:
            self.last_number = ""
        if call["number"]:
            self.last_number = call["number"]
        elif self.own and self.dialed and not self.last_number:
            self.last_number = self.dialed
        if state != self.reported:
            if self.reported is None and state == "active" and path in self.dialed_paths:
                self.say_call("dialing", self.last_number)
            self.reported = state
            if state == "active":
                self.active_since = time.monotonic()
                self.activate_tried = False
                self.silence_told = False
            else:
                self.active_since = None
            self.say_call(state, self.last_number)
        self.set_busy()

    def say_call(self, state, number):
        message = {"event": "call", "state": state}
        if number:
            message["number"] = number
        self.emit(message)

    def wants_sound(self):
        return bool(self.own) or self.claiming() or self.sound_latched

    def set_busy(self):
        if self.reported is not None or self.audio_open or self.dial_pending or self.wants_sound():
            self.busy.set()
        else:
            self.busy.clear()

    def method(self, path, interface, name, arguments=(), limit=8.0, reply=True):
        code, out, err = busctl(["call", SERVICE, path, interface, name] + list(arguments), limit, reply=reply)
        if code != 0:
            log(name + " on " + path + " failed: " + (last_line(err) or last_line(out) or str(code)))
        return code, last_line(err) or last_line(out)

    def end_own(self):
        if self.lost:
            return False
        placing = self.claim_dial and self.claiming()
        if not self.own and not self.claiming():
            return True
        quick = self.stopping.is_set()
        limit = STOP_HANGUP_SECONDS if quick else 8.0
        had = bool(self.own)
        hung = {}
        if quick:
            for _, path, _ in self.live_calls():
                if path in self.own:
                    hung[path] = self.method(path, CALL_IFACE, "Hangup", limit=limit)[0] == 0
        seen = self.resync()
        self.sort_calls()
        if had and not self.own and not seen and True not in hung.values():
            self.claim_until = 0.0
            self.claim_dial = False
            if not quick:
                self.fatal(LOST_MESSAGE)
            self.lost = True
            self.forget_call()
            return False
        live = self.live_calls()
        mine = [path for _, path, _ in live if path in self.own]
        alone = all(path in self.own for _, path, _ in live)
        for path in mine:
            if path not in hung:
                hung[path] = self.method(path, CALL_IFACE, "Hangup", limit=limit)[0] == 0
        left = [path for path in mine if not hung[path]]
        if self.gateway is not None and alone and (left or (placing and not mine)):
            if self.method(self.gateway, AG_IFACE, "HangupAll", limit=limit)[0] == 0:
                left = []
        for path in mine:
            if path not in left:
                self.calls.pop(path, None)
        if True in hung.values() or (mine and not left):
            self.ended_some = True
        self.claim_until = 0.0
        self.claim_dial = False
        self.sort_calls()
        if had and not self.own and self.reported is not None:
            self.forget_call()
            self.say_call("ended", self.last_number)
        self.publish(True)
        return not left

    def place(self, gateway, number):
        code, detail = self.method(gateway, AG_IFACE, "Dial", ["s", number], DIAL_SECONDS)
        self.events.put(("dialed", (number, code, detail)))

    def on_dialed(self, number, code, detail):
        self.dial_pending = False
        abandoned = self.dial_abandoned
        self.dial_abandoned = False
        unsure = code == 124 or (code != 0 and "timed out" in detail.lower())
        if code != 0 and not unsure:
            if not abandoned:
                self.problem("The phone did not start the call" + (": " + detail if detail else "") + ".")
            self.publish()
            return
        self.dialed = number
        self.claim(True)
        if abandoned:
            if not self.end_own():
                self.problem(UNCONFIRMED_MESSAGE)
            return
        if unsure:
            self.problem(UNSURE_MESSAGE)
        self.publish()
        if not self.own:
            self.soon()

    def on_mine(self):
        self.sort_calls()
        placed = [path for _, path, call in self.live_calls() if call["state"] in PLACED_STATES]
        if placed:
            self.take(placed)
        else:
            self.claim(False)
        if self.gateway is None:
            self.sound_latched = True
        self.publish()

    def on_command(self, command):
        name = command.get("cmd")
        if name == "quit":
            self.shutdown(0)
        if name == "mine":
            self.on_mine()
            return
        if name not in ("dial", "answer", "hangup"):
            self.problem("The bridge does not know the command " + json.dumps(name) + ".")
            return
        if self.control != "bluetooth":
            self.problem("This run carries only the sound of the call, so it cannot " + ("hang up" if name == "hangup" else name) + ".")
            return
        if self.gateway is None:
            self.resync()
        if self.gateway is None:
            self.telephony_told = False
            self.tell_no_telephony()
            return
        if name == "dial":
            number = re.sub(r"[\s().\-]", "", str(command.get("number", "")))
            if not DIALABLE.match(number):
                self.problem("This is not a number the phone can dial. Nothing was dialed.")
                return
            if self.dial_pending:
                self.problem("Bluebox is already dialing through the phone, so it did not dial " + number + ".")
                return
            self.resync()
            self.sort_calls()
            if self.live_calls():
                self.problem("The phone is already on a call, so Bluebox did not dial " + number + ".")
                self.publish()
                return
            self.dial_pending = True
            threading.Thread(target=self.place, args=(self.gateway, number), daemon=True).start()
            self.set_busy()
        elif name == "answer":
            ringing = [path for _, path, call in self.live_calls() if call["state"] == "incoming"]
            ringing += [path for _, path, call in self.live_calls() if call["state"] == "waiting"]
            if not ringing:
                self.problem("No call is ringing on the phone, so there is nothing to answer.")
                return
            code, detail = self.method(ringing[0], CALL_IFACE, "Answer")
            if code == 0:
                self.take([ringing[0]])
            else:
                self.problem("The phone did not answer the call" + (": " + detail if detail else "") + ".")
        else:
            if self.dial_pending:
                self.dial_abandoned = True
                self.claim(True)
            if not self.end_own():
                self.problem(UNCONFIRMED_MESSAGE)
        self.soon()

    def stop_streams(self):
        self.playout.attach(None)
        for proc in (self.recorder, self.player):
            end_process(proc)
        self.recorder = None
        self.player = None

    def start_streams(self, nodes):
        self.stop_streams()
        tail = ["--raw", "--rate", str(RATE), "--channels", "1", "--format", "s16"]
        try:
            self.recorder = subprocess.Popen(
                ["pw-record", "--target", nodes[0][0]]
                + tail
                + ["--latency", "40ms", "-P", "{ node.dont-reconnect = true node.name = bluebox-handsfree-hears }", "-"],
                stdin=subprocess.DEVNULL,
                stdout=subprocess.PIPE,
                stderr=subprocess.DEVNULL,
            )
            self.player = subprocess.Popen(
                ["pw-play", "--target", nodes[1][0]]
                + tail
                + ["--latency", "60ms", "-P", "{ node.dont-reconnect = true node.name = bluebox-handsfree-says }", "-"],
                stdin=subprocess.PIPE,
                stdout=subprocess.DEVNULL,
                stderr=subprocess.DEVNULL,
                bufsize=0,
            )
        except OSError as failure:
            self.stop_streams()
            self.problem("The sound of the call could not be opened on this computer: " + str(failure) + ".")
            return False
        self.node_ids = (nodes[0][1], nodes[1][1])
        self.streams_since = time.monotonic()
        threading.Thread(target=self.read_recorder, args=(self.recorder,), daemon=True).start()
        self.playout.attach(self.player)
        return True

    def tell_other_device(self):
        if self.device_told:
            return
        self.device_told = True
        self.problem(
            "No sound of this phone's calls is named \""
            + self.audio_device
            + "\", so the call has no sound on this computer. On Linux the sound of a call comes over Bluetooth only: choose no sound device of the call on the Setup page."
        )

    def on_nodes(self, nodes):
        now = time.monotonic()
        if not self.wants_sound():
            if self.audio_open or self.recorder is not None or self.player is not None:
                self.close_audio()
            return
        if nodes == OTHER_DEVICE:
            self.tell_other_device()
            nodes = None
        if nodes is None:
            if self.audio_open:
                if self.nodes_missing_since is None:
                    self.nodes_missing_since = now
                elif now - self.nodes_missing_since >= NODE_GRACE_SECONDS:
                    self.close_audio()
            return
        self.nodes_missing_since = None
        ids = (nodes[0][1], nodes[1][1])
        alive = (
            self.recorder is not None
            and self.player is not None
            and self.recorder.poll() is None
            and self.player.poll() is None
        )
        if alive and ids == self.node_ids:
            return
        if self.quick_ends >= STREAM_TRIES and now - self.streams_since < STREAM_PAUSE_SECONDS:
            return
        if self.start_streams(nodes) and not self.audio_open:
            self.audio_open = True
            self.emit({"event": "audio", "open": True})
            self.set_busy()

    def on_stream_end(self):
        if self.node_ids is None:
            return
        self.node_ids = None
        if time.monotonic() - self.streams_since >= 1.0:
            self.quick_ends = 0
            return
        self.quick_ends += 1
        if self.quick_ends == STREAM_TRIES:
            self.problem(
                "The PipeWire tools pw-record and pw-play stop as soon as they start, so the sound of the call cannot pass through this computer. A newer PipeWire may be needed."
            )

    def close_audio(self):
        self.stop_streams()
        self.node_ids = None
        self.nodes_missing_since = None
        if self.audio_open:
            self.audio_open = False
            self.emit({"event": "audio", "open": False})
        self.set_busy()

    def tick(self):
        now = time.monotonic()
        if self.audio_open and not self.wants_sound():
            self.close_audio()
        if now >= self.next_resync:
            self.resync()
            self.publish()
            if self.gateway is None and now >= self.next_link_check:
                self.next_link_check = now + 5.0
                if self.connected() is False:
                    self.fatal("The phone " + self.name + " disconnected from this computer.")
        if self.own and self.reported == "active" and not self.audio_open and self.active_since is not None:
            waited = now - self.active_since
            if waited >= ACTIVATE_AFTER_SECONDS and not self.activate_tried:
                self.activate_tried = True
                if self.gateway is not None:
                    self.method(self.gateway, TRANSPORT_IFACE, "Activate", limit=ACTIVATE_SECONDS, reply=False)
            if waited >= SILENT_AFTER_SECONDS and not self.silence_told:
                self.silence_told = True
                self.problem(
                    "The call is connected, but its sound did not come to this computer. On the phone, choose this computer as the sound output of the call."
                )

    def loop(self):
        while True:
            try:
                kind, value = self.events.get(timeout=0.2)
            except queue.Empty:
                kind, value = "idle", None
            try:
                if kind == "command":
                    self.on_command(value)
                elif kind == "unreadable":
                    self.problem("The bridge was sent a line it cannot read: " + value)
                elif kind in ("eof", "signal"):
                    self.shutdown(0)
                elif kind == "dialed":
                    self.on_dialed(*value)
                elif kind == "monitor":
                    self.on_monitor(value)
                elif kind == "monitor_exit":
                    if value is self.monitor:
                        log("busctl monitor ended; reading the call state once a second instead")
                        self.monitor_alive = False
                        self.soon(0.0)
                elif kind == "nodes":
                    self.on_nodes(value)
                elif kind in ("recorder_exit", "player_exit"):
                    if value is self.recorder or value is self.player:
                        self.on_stream_end()
                self.tick()
            except SystemExit:
                raise
            except Exception as failure:
                log("unexpected " + type(failure).__name__ + ": " + str(failure))
                self.soon(1.0)

    def shutdown(self, code):
        self.stopping.set()
        for number in STOP_SIGNALS:
            try:
                signal.signal(number, signal.SIG_IGN)
            except (OSError, ValueError):
                pass
        unsure = self.dial_pending
        if unsure:
            self.dial_pending = False
            self.claim(True)
        try:
            if not self.end_own():
                self.problem(UNCONFIRMED_MESSAGE)
            elif unsure and not self.ended_some:
                self.problem(UNSURE_MESSAGE)
        except Exception as failure:
            log("ending the call failed: " + str(failure))
        try:
            self.close_audio()
        except Exception as failure:
            log("closing the sound failed: " + str(failure))
        self.playout.close()
        end_process(self.monitor)
        self.drain_out()
        try:
            sys.stderr.flush()
        except (OSError, ValueError):
            pass
        os._exit(code)


def end_process(proc):
    if proc is None:
        return
    try:
        if proc.stdin is not None:
            proc.stdin.close()
    except (OSError, ValueError):
        pass
    if proc.poll() is None:
        try:
            proc.terminate()
            proc.wait(timeout=1.0)
        except subprocess.TimeoutExpired:
            proc.kill()
            try:
                proc.wait(timeout=1.0)
            except subprocess.TimeoutExpired:
                pass
        except OSError:
            pass


def run_command(options):
    bridge = Bridge(options.phone, options.audio_device, options.control)
    for number in STOP_SIGNALS:
        signal.signal(number, bridge.on_signal)
    threading.Thread(target=bridge.write_out, daemon=True).start()
    if not ADDRESS.match(options.phone):
        bridge.fatal("This is not the Bluetooth address of a phone: " + options.phone[:40] + ".")
    try:
        bridge.start()
        bridge.loop()
    except SystemExit:
        raise
    except Exception as failure:
        log("unexpected " + type(failure).__name__ + ": " + str(failure))
        bridge.fatal("The hands-free bridge stopped on an error it did not expect: " + str(failure) + ".")
    return 0


def main():
    parser = argparse.ArgumentParser(prog="bluebox-handsfree")
    commands = parser.add_subparsers(dest="command", required=True)
    commands.add_parser("list")
    commands.add_parser("setup")
    run = commands.add_parser("run")
    run.add_argument("--phone", required=True)
    run.add_argument("--audio-device", default="")
    run.add_argument("--control", choices=("bluetooth", "none"), default="bluetooth")
    options = parser.parse_args()
    if options.command == "list":
        return list_command()
    if options.command == "setup":
        return setup_command()
    return run_command(options)


if __name__ == "__main__":
    sys.exit(main())
