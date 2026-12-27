using System;
using System.Collections.Generic;
using System.Runtime.InteropServices;
using UnityEngine;

namespace Hearthroom.Web
{
    // One client per scene owner. Dispose detaches callbacks without stopping shared AI.
    public sealed class StageClient : IDisposable
    {
        readonly HearthroomBridge bridge;
        readonly HashSet<int> pending = new HashSet<int>();
        readonly List<Subscription> listeners = new List<Subscription>();
        bool disposed;
        public event Action<float, float> Tap;
        public event Action<string, string> TextInput;

        public StageClient(HearthroomBridge bridge)
        {
            this.bridge = bridge ? bridge : throw new ArgumentNullException(nameof(bridge));
            bridge.StageEvent += Receive;
            Available = Send("version") == 1;
        }
        public bool Available { get; }

#if UNITY_WEBGL && !UNITY_EDITOR
        [DllImport("__Internal")]
        static extern int HearthroomStage(string op, int id, string key, string json, int flags);
#endif
        internal static int Send(string op, int id = 0, string key = "", string json = "{}", int flags = 0)
        {
#if UNITY_WEBGL && !UNITY_EDITOR
            return HearthroomStage(op, id, key ?? "", json ?? "null", flags);
#else
            return 0;
#endif
        }

        void Receive(Reply packet)
        {
            if (disposed) return;
            if (packet.kind == "stage:tap") Tap?.Invoke(packet.x, packet.y);
            else if (bridge.inputOwner == this) {
                if (packet.name != "change") bridge.inputOwner = null;
                TextInput?.Invoke(packet.name, packet.text);
            }
        }

        // managed is opt-in for bridge-owned batches. Parameters remain lossless JSON.
        public int Call(string method, string paramsJson, Action<Reply> done,
                        Action<string, string> onDelta = null, bool managed = false)
        {
            if (disposed) throw new ObjectDisposedException(nameof(StageClient));
            return bridge.CallStage(Available, pending, method, paramsJson, reply => {
                pending.Remove(reply.id);
                if (!disposed) done?.Invoke(reply);
            }, onDelta, managed);
        }

        [Serializable] sealed class Context<T> { public string id; public T vars; }

        // Use Call with a JSON object when options or explicit nulls are required.
        public int RunContext<TVars>(string id, TVars vars, Action<Reply> done,
                                     Action<string, string> onDelta = null) =>
            Call("context.run", JsonUtility.ToJson(new Context<TVars> { id = id, vars = vars }), done, onDelta);

        // True means the stop signal was sent. Settlement still comes from the original callback.
        public bool Cancel(int requestId) =>
            !disposed && pending.Contains(requestId) && Send("cancel", requestId) == 1;

        sealed class Subscription : IDisposable
        {
            Action release;
            public Subscription(Action release) { this.release = release; }
            public void Dispose() { var fn = release; release = null; fn?.Invoke(); }
        }

        public IDisposable Subscribe(string name, Action<string> onJson)
        {
            if (disposed) throw new ObjectDisposedException(nameof(StageClient));
            if (!Available) return null;
            if (onJson == null) throw new ArgumentNullException(nameof(onJson));
            if (!bridge.subscriptions.TryGetValue(name, out var list)) {
                list = new List<Action<string>>();
                bridge.subscriptions.Add(name, list);
            }
            Action<string> handler = json => onJson(json);
            list.Add(handler);
            Subscription ticket = null;
            ticket = new Subscription(() => {
                listeners.Remove(ticket);
                if (list.Remove(handler) && list.Count == 0) {
                    bridge.subscriptions.Remove(name);
                    Send("unsubscribe", key: name);
                }
            });
            listeners.Add(ticket);
            if (list.Count == 1 && Send("subscribe", key: name) != 1) {
                ticket.Dispose();
                return null;
            }
            return ticket;
        }

        [Serializable] sealed class InputOptions {
            public string value, label, placeholder, submitLabel, cancelLabel, position;
        }
        [Serializable] sealed class Display { public string text, position; }

        public bool OpenInput(string value = "", string label = "", string placeholder = "",
                              string submitLabel = "", string cancelLabel = "", string position = "bottom")
        {
            if (disposed || !Available) return false;
            var settings = new InputOptions {
                value = value, label = label, placeholder = placeholder, submitLabel = submitLabel,
                cancelLabel = cancelLabel, position = position
            };
            if (Send("open", json: JsonUtility.ToJson(settings)) != 1) return false;
            bridge.inputOwner = this;
            return true;
        }

        public void CloseInput()
        {
            if (bridge.inputOwner != this) return;
            bridge.inputOwner = null;
            Send("close");
        }

        public bool ShowText(string text, string position = "top")
        {
            if (disposed || !Available || Send("show", json: JsonUtility.ToJson(new Display { text = text, position = position })) != 1)
                return false;
            bridge.textOwner = this;
            return true;
        }

        public void HideText()
        {
            if (bridge.textOwner != this) return;
            bridge.textOwner = null;
            Send("hide");
        }

        public void Dispose()
        {
            if (disposed) return;
            disposed = true;
            bridge.StageEvent -= Receive;
            CloseInput();
            HideText();
            foreach (var ticket in listeners.ToArray()) ticket.Dispose();
            foreach (var id in pending) bridge.Forget(id);
            pending.Clear();
            Tap = null;
            TextInput = null;
        }
    }
}
