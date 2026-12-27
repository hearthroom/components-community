using System;
using System.Runtime.InteropServices;
using UnityEngine;

namespace Hearthroom.Web
{
    [Serializable] public sealed class RoomMember { public string id, name, presence; public bool spectator; }
    [Serializable] public sealed class RoomLead { public string id; public bool self; public int term; }
    [Serializable] public sealed class RoomPick { public string id, json; }
    [Serializable] public sealed class RoomTurn
    {
        public int stepId, round;
        public string status;
        public bool canSubmit, submitted, actorLeft;
        public RoomPick[] picks;
    }
    [Serializable] public sealed class RoomState
    {
        public bool available, roomAi, roomAsk;
        public string pending, connection, code, self, host, aiStatus;
        public RoomMember[] members;
        public RoomLead lead;
        public RoomTurn turn;
    }

    // Request callbacks receive Reply.room (current state) and Reply.json (SDK result).
    // Listen on HearthroomBridge.Changed for room:* packets, including room:tap.
    public sealed class RoomClient
    {
        readonly HearthroomBridge bridge;
        public RoomClient(HearthroomBridge bridge) { this.bridge = bridge; }

#if UNITY_WEBGL && !UNITY_EDITOR
        [DllImport("__Internal")] static extern int HearthroomRoomGame();
        public static bool IsRoomGame => HearthroomRoomGame() != 0;
#else
        public static bool IsRoomGame => false;
#endif

        [Serializable] sealed class Request
        {
            public string type = "room";
            public string op, code, member, text, to, json, key, version, context, step, retry;
            public int capacity, stepId;
            public long after;
            public bool manual, defaultMembers, defaultReaders;
            public string[] members, readers;
        }

        void Call(Request request, Action<Reply> done)
        {
            // JsonUtility can serialize omitted arrays as []. Preserve the author's choice.
            request.defaultMembers = request.members == null;
            request.defaultReaders = request.readers == null;
            if (request.members?.Length == 0 || request.readers?.Length == 0 ||
                ((request.op == "text" || request.op == "action" || request.op == "run") &&
                    string.IsNullOrWhiteSpace(request.to))) {
                done?.Invoke(new Reply { kind="reply", code="INVALID_ARGS" });
                return;
            }
            bridge.Send(JsonUtility.ToJson(request), done);
        }
        public void Watch(Action<Reply> done) => Call(new Request { op="watch" }, done);
        public void Create(int capacity, Action<Reply> done, bool manual=false) =>
            Call(new Request { op="create", capacity=capacity, manual=manual }, done);
        public void Join(string code, Action<Reply> done) => Call(new Request { op="join", code=code ?? "" }, done);
        public void Invite(Action<Reply> done) => Call(new Request { op="invite" }, done);
        public void Link(Action<Reply> done) => Call(new Request { op="link" }, done);
        public void Leave(Action<Reply> done) => Call(new Request { op="leave" }, done);
        public void Text(string text, Action<Reply> done, string to="everyone", string[] members=null) =>
            Call(new Request { op="text", text=text, to=to, members=members }, done);
        public void Action(string json, Action<Reply> done, string to="everyone", string[] members=null) =>
            Call(new Request { op="action", json=json, to=to, members=members }, done);
        public void Messages(long after, Action<Reply> done) => Call(new Request { op="messages", after=after }, done);
        public void Read(string key, Action<Reply> done) => Call(new Request { op="read", key=key }, done);
        // Pass the exact version returned by Read, or null to create a missing key.
        public void Write(string key, string json, string version, Action<Reply> done, string[] readers=null) =>
            Call(new Request { op="write", key=key, json=json, version=version, readers=readers }, done);
        public void Remove(string key, string version, Action<Reply> done) =>
            Call(new Request { op="remove", key=key, version=version }, done);
        public void Pass(string member, Action<Reply> done) => Call(new Request { op="pass", member=member }, done);
        public void Claim(Action<Reply> done) => Call(new Request { op="claim" }, done);
        public void Release(Action<Reply> done) => Call(new Request { op="release" }, done);
        public void Run(string context, string varsJson, string step, Action<Reply> done,
                        string retry=null, string to="everyone", string[] members=null) =>
            Call(new Request { op="run", context=context, json=varsJson, step=step,
                retry=retry, to=to, members=members }, done);
        public void Ask(string context, string varsJson, string step, Action<Reply> done, string retry=null) =>
            Call(new Request { op="ask", context=context, json=varsJson, step=step, retry=retry }, done);

        // Optional simultaneous turns, driven by community/multiplayer-turns.
        public void StartTurn(string[] members, Action<Reply> done) =>
            Call(new Request { op="startTurn", members=members }, done);
        public void Submit(int stepId, string json, Action<Reply> done) =>
            Call(new Request { op="submit", stepId=stepId, json=json }, done);
    }
}
