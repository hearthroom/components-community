using System;
using System.Collections.Generic;
using System.Runtime.InteropServices;
using UnityEngine;
using UnityEngine.Scripting;

namespace Hearthroom.Web
{
    [Serializable]
    public sealed class Reply
    {
        public int id;
        public float x, y;
        public string json, version, data, name, piece, text;
        public RoomState room;
        public bool ok, flag;
        public string kind, code, state, rows, events;
    }

    // Keep one active receiver across scene loads. JSON from the player stays on its canvas.
    public sealed class HearthroomBridge : MonoBehaviour
    {
        public event Action<Reply> Changed;
        readonly Dictionary<int, Action<Reply>> waiting = new Dictionary<int, Action<Reply>>();
        readonly Dictionary<int, Action<string, string>> streams = new Dictionary<int, Action<string, string>>();
        readonly Queue<Reply> deferred = new Queue<Reply>();
        internal readonly Dictionary<string, List<Action<string>>> subscriptions = new Dictionary<string, List<Action<string>>>();
        internal event Action<Reply> StageEvent;
        int nextId;
        internal StageClient inputOwner, textOwner;
        bool editing;
#if UNITY_WEBGL && !UNITY_EDITOR
        bool previousCapture;
#endif

        void Update()
        {
            for (int n = deferred.Count; n > 0; --n) Complete(deferred.Dequeue());
        }

        void SetEditing(bool flag)
        {
            if (editing == flag) return;
            editing = flag;
#if UNITY_WEBGL && !UNITY_EDITOR
            if (flag) previousCapture = WebGLInput.captureAllKeyboardInput;
            WebGLInput.captureAllKeyboardInput = flag ? false : previousCapture;
#endif
        }

        void OnDestroy() { SetEditing(false); }
        float previousSpeed = 1;
        bool paused, muted;
        static HearthroomBridge instance;

        public static HearthroomBridge Open()
        {
            if (instance == null) {
                var receiver = new GameObject("Hearthroom");
                DontDestroyOnLoad(receiver);
                instance = receiver.AddComponent<HearthroomBridge>();
            }
            return instance;
        }

#if UNITY_WEBGL && !UNITY_EDITOR
        [DllImport("__Internal")]
        static extern int HearthroomRequest(int id, string json);
#endif
        [Serializable] class Command<T> { public string type = "dispatch", command; public T args; }
        [Serializable] class Step { public string step; }
        [Serializable] class Turn { public string type = "turn"; public Step[] steps; }

        public void Dispatch<T>(string command, T args, Action<Reply> done) =>
            Send(JsonUtility.ToJson(new Command<T> { command = command, args = args }), done);
        public void Ask(string step, Action<Reply> done) =>
            Send(JsonUtility.ToJson(new Turn { steps = new[] { new Step { step = step } } }), done);
        public void Save(Action<Reply> done) => Send("{\"type\":\"checkpoint\"}", done);
        public void Load(Action<Reply> done) => Send("{\"type\":\"restore\"}", done);
        public void State(Action<Reply> done) => Send("{\"type\":\"state\"}", done);

        internal void Send(string json, Action<Reply> done)
        {
            int id = ++nextId;
            waiting[id] = done;
#if UNITY_WEBGL && !UNITY_EDITOR
            if (HearthroomRequest(id, json) == 1) return;
#endif
            waiting.Remove(id);
            done?.Invoke(new Reply { kind = "reply", id = id, code = "bridge_unavailable" });
        }

        internal int CallStage(bool available, HashSet<int> pending, string method, string json, Action<Reply> done,
                               Action<string, string> delta, bool managed)
        {
            int id = ++nextId;
            waiting[id] = done;
            // Invalid arguments can finish synchronously, even before Send returns.
            pending.Add(id);
            if (delta != null) streams[id] = delta;
            int flags = (delta == null ? 0 : 1) | (managed ? 2 : 0);
            if (!available || StageClient.Send("call", id, method, json, flags) == 0)
                deferred.Enqueue(new Reply { kind = "reply", id = id, code = "NOT_SUPPORTED", json = "null" });
            return id;
        }

        internal void Forget(int id) { waiting.Remove(id); streams.Remove(id); }

        void Complete(Reply packet)
        {
            if (!waiting.TryGetValue(packet.id, out var callback)) return;
            Forget(packet.id);
            callback?.Invoke(packet);
        }

        [Preserve]
        public void Receive(string json)
        {
            var packet = JsonUtility.FromJson<Reply>(json);
            switch (packet.kind) {
                case "reply": Complete(packet); return;
                case "stage:delta":
                    if (streams.TryGetValue(packet.id, out var stream)) stream(packet.piece, packet.text);
                    return;
                case "stage:event":
                    if (subscriptions.TryGetValue(packet.name, out var list)) {
                        foreach (var fn in list.ToArray()) {
                            if (list.Contains(fn)) fn(packet.json);
                        }
                    }
                    return;
                case "stage:editing": SetEditing(packet.flag); return;
                case "stage:tap":
                case "stage:text": StageEvent?.Invoke(packet); return;
            }
            if (packet.kind == "pause" && packet.flag != paused) {
                if (packet.flag) previousSpeed = Time.timeScale;
                paused = packet.flag;
                Time.timeScale = paused ? 0 : previousSpeed;
            }
            if (packet.kind == "mute") muted = packet.flag;
            if (packet.kind == "mute" || packet.kind == "pause") AudioListener.pause = muted || paused;
            Changed?.Invoke(packet);
        }
    }
}
