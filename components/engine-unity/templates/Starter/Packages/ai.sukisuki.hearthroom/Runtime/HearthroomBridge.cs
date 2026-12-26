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
        public bool ok, flag;
        public string kind, code, state, rows, events;
    }

    // Keep one active receiver across scene loads. JSON from the player stays on its canvas.
    public sealed class HearthroomBridge : MonoBehaviour
    {
        public event Action<Reply> Changed;
        readonly Dictionary<int, Action<Reply>> waiting = new Dictionary<int, Action<Reply>>();
        int nextId;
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

        void Send(string json, Action<Reply> done)
        {
            int id = ++nextId;
            waiting[id] = done;
#if UNITY_WEBGL && !UNITY_EDITOR
            if (HearthroomRequest(id, json) == 1) return;
#endif
            waiting.Remove(id);
            done?.Invoke(new Reply { kind = "reply", id = id, code = "bridge_unavailable" });
        }

        [Preserve]
        public void Receive(string json)
        {
            var packet = JsonUtility.FromJson<Reply>(json);
            if (packet.kind == "reply") {
                if (!waiting.TryGetValue(packet.id, out var callback)) return;
                waiting.Remove(packet.id);
                callback?.Invoke(packet);
                return;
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
