using System;
using System.Collections;
using System.Collections.Generic;
using Hearthroom.Web;
using UnityEngine;

// Add the shared JSON as a TextAsset under Assets/Resources before exporting.
public sealed class StageSeats : MonoBehaviour
{
    const string SaveKey = "stage-seats-logbook";
    const int ModelSeat = 0;
    static readonly string[] SeatIds = { "A", "B", "C" };
    static readonly Rect StartButton = new Rect(.04f, .42f, .92f, .11f);
    static readonly Rect ModelButton = new Rect(.04f, .56f, .92f, .11f);
    static readonly Rect RestoreButton = new Rect(.04f, .70f, .92f, .11f);
    static readonly Rect StopButton = new Rect(.04f, .84f, .92f, .11f);

    [Serializable] sealed class Clue { public string seat, marker, text; }
    [Serializable] sealed class Scenario { public string brief; public Clue[] clues; }
    [Serializable] sealed class Capabilities { public bool contexts, channels; }
    [Serializable] sealed class ChannelEvent { public string kind, speaker, text; public string[] audience; }
    [Serializable] sealed class Append { public ChannelEvent[] events; }
    [Serializable] sealed class ContextId { public string id; }
    [Serializable] sealed class Variables { public string task; }
    [Serializable] sealed class RunOptions { public string instance; }
    [Serializable] sealed class VoteOptions { public string instance, tool; }
    [Serializable] sealed class CallArgs { public string id; public Variables vars; public RunOptions options; }
    [Serializable] sealed class VoteArgs { public string id; public Variables vars; public VoteOptions options; }
    [Serializable] sealed class Ballot { public string target; }
    [Serializable] sealed class ToolCall { public string name; public Ballot args; public bool valid; }
    [Serializable] sealed class Answer { public string status, text; public bool settled; public ToolCall toolCall; }
    [Serializable] sealed class Token { public string token; }
    [Serializable] sealed class Key { public string key; }
    [Serializable] sealed class SavedRound { public string token, summary; }
    [Serializable] sealed class Store { public string key; public SavedRound value; }

    StageClient stage;
    IDisposable routeChange;
    Scenario scenario;
    bool available, running, stop, responseReady;
    int request;
    public string Status { get; private set; } = "Checking Stage features.";
    Reply response;
    string previousToken;

    [RuntimeInitializeOnLoadMethod(RuntimeInitializeLoadType.BeforeSceneLoad)]
    static void Install()
    {
        var host = HearthroomBridge.Open().gameObject;
        if (!host.GetComponent<StageSeats>()) host.AddComponent<StageSeats>();
    }

    void Start()
    {
        stage = new StageClient(HearthroomBridge.Open());
        stage.Tap += OnTap;
        routeChange = stage.Subscribe("conversation:switch", _ => {
            StopAllCoroutines();
            request = 0;
            running = false;
            Message("Conversation changed. Open the logbook again in the new conversation.");
        });
        var data = Resources.Load<TextAsset>("stage-seats-case");
        if (data != null) scenario = JsonUtility.FromJson<Scenario>(data.text);
        stage.Call("capabilities", "{}", reply => {
            var caps = reply.ok ? JsonUtility.FromJson<Capabilities>(reply.json) : null;
            available = caps != null && caps.contexts && caps.channels && scenario?.clues?.Length == 3;
            Message(available
                ? "Hear three witnesses, then see how they vote."
                : "Offline clues: bell, ticket and slow clock. C moved the logbook.");
        });
    }

    void OnDestroy()
    {
        routeChange?.Dispose();
        if (stage == null) return;
        stage.Tap -= OnTap;
        stage.HideText();
        stage.Dispose();
    }

    void Message(string text)
    {
        Status = text;
        stage.ShowText(text, "top");
    }

    void OnTap(float x, float y)
    {
        var point = new Vector2(x, y);
        if (running)
        {
            if (StopButton.Contains(point))
            {
                stop = true;
                if (request > 0) stage.Cancel(request);
            }
            return;
        }
        if (!available) return;
        if (StartButton.Contains(point)) StartCoroutine(RunRound());
        else if (RestoreButton.Contains(point)) StartCoroutine(Restore());
        else if (ModelButton.Contains(point))
        {
            // This call starts inside the original pointer event.
            stage.Call("context.pickModel", JsonUtility.ToJson(new ContextId { id = Context(ModelSeat) }), reply =>
                Message(!reply.ok ? reply.code : reply.json == "null" ? "Model unchanged." : "Model selected for witness A."));
        }
    }

    void OnGUI()
    {
        Draw(StartButton, "Start three witnesses");
        Draw(ModelButton, "Choose witness A model");
        Draw(RestoreButton, "Restore saved result");
        Draw(StopButton, "Stop after the current request");
    }

    static void Draw(Rect area, string text) => GUI.Box(new Rect(area.x * Screen.width,
        area.y * Screen.height, area.width * Screen.width, area.height * Screen.height), text);

    static string Context(int seat) => "seat_" + SeatIds[seat].ToLowerInvariant();
    static ChannelEvent Event(string kind, string speaker, string audience, string text) =>
        new ChannelEvent { kind = kind, speaker = speaker, audience = new[] { audience }, text = text };
    static string Args(object value) => JsonUtility.ToJson(value);

    // Keep Stop reachable. Only the preview is shortened, never the channel event.
    static string StreamPreview(string text)
    {
        const int limit = 36;
        int start = text.Length;
        for (int i = 0; i < limit && start > 0; i++)
        {
            start--;
            if (start > 0 && char.IsSurrogatePair(text, start - 1)) start--;
        }
        if (start > 0)
        {
            // Replace the first preview character with the ellipsis.
            start += char.IsSurrogatePair(text, start) ? 2 : 1;
            text = "…" + text.Substring(start);
        }
        return text.Replace('\n', ' ').Replace('\r', ' ').Replace('\t', ' ')
            .Replace('\u2028', ' ').Replace('\u2029', ' ').Replace('\u0085', ' ');
    }

    IEnumerator Call(string method, string args, bool stream = false)
    {
        responseReady = false;
        request = stage.Call(method, args, reply => { response = reply; responseReady = true; },
            stream ? (piece, text) => { if (!stop) Message(StreamPreview(text)); } : (Action<string, string>)null);
        while (!responseReady) yield return null;
        request = 0;
    }

    bool Continue()
    {
        if (response.ok && !stop) return true;
        running = false;
        Message(stop ? "The round stopped." : response.code);
        return false;
    }

    IEnumerator RunRound()
    {
        running = true;
        stop = false;
        previousToken = null;
        string instance = "witness-" + Guid.NewGuid().ToString("N");
        yield return Call("save.get", Args(new Key { key = SaveKey }));
        if (!Continue()) yield break;
        if (response.json != "null") previousToken = JsonUtility.FromJson<SavedRound>(response.json)?.token;
        // The example owns this conversation's stream. Clear it only after Start.
        yield return Call("channel.restore", "{\"token\":null}");
        if (!Continue()) yield break;
        var events = new List<ChannelEvent> { Event("brief", "Host", "all", scenario.brief) };
        foreach (var clue in scenario.clues)
            events.Add(Event("clue", "Host", clue.seat, clue.marker + " " + clue.text));
        yield return Call("channel.append", Args(new Append { events = events.ToArray() }));
        if (!Continue()) yield break;

        for (int seat = 0; seat < SeatIds.Length; seat++)
        {
            yield return Call("context.run", Args(new CallArgs {
                id = Context(seat), vars = new Variables { task = "Give your public statement." },
                options = new RunOptions { instance = instance }
            }), true);
            if (!Continue()) yield break;
            var answer = ParseAnswer();
            if (answer == null || string.IsNullOrWhiteSpace(answer.text)) { StopWith("No complete statement."); yield break; }
            yield return Call("channel.append", Args(new Append {
                events = new[] { Event("speech", SeatIds[seat], "all", answer.text) }
            }));
            if (!Continue()) yield break;
        }

        var votes = new int[3];
        for (int seat = 0; seat < SeatIds.Length; seat++)
        {
            yield return Call("context.run", Args(new VoteArgs {
                id = Context(seat), vars = new Variables { task = "Vote for A, B or C." },
                options = new VoteOptions { instance = instance, tool = "seat_vote" }
            }));
            if (!Continue()) yield break;
            var ballot = ParseAnswer()?.toolCall;
            var target = Array.IndexOf(SeatIds, ballot?.args?.target);
            if (ballot == null || !ballot.valid || ballot.name != "seat_vote" || target < 0)
            {
                StopWith("Vote unavailable. Choose a model that supports tools.");
                yield break;
            }
            votes[target]++;
        }

        string result = $"Votes  A {votes[0]}   B {votes[1]}   C {votes[2]}. C moved the logbook.";
        yield return Call("channel.checkpoint", "{}");
        var token = response.ok ? JsonUtility.FromJson<Token>(response.json)?.token : null;
        if (stop && !string.IsNullOrEmpty(token) && token != previousToken)
        {
            // No save write was sent. Release only the unused new checkpoint.
            yield return Call("channel.unpin", Args(new Token { token = token }));
            StopWith("The round stopped.");
            yield break;
        }
        if (!Continue()) yield break;
        if (string.IsNullOrEmpty(token)) { StopWith("Could not keep this result."); yield break; }
        // A failed or interrupted write may have committed. Keep both tokens until readback.
        yield return Call("save.set", Args(new Store { key = SaveKey, value = new SavedRound { token = token, summary = result } }));
        if (!Continue()) yield break;
        if (!string.IsNullOrEmpty(previousToken) && previousToken != token)
            yield return Call("channel.unpin", Args(new Token { token = previousToken }));
        StopWith(result);
    }

    Answer ParseAnswer()
    {
        try
        {
            var result = JsonUtility.FromJson<Answer>(response.json);
            return result != null && result.status == "complete" && result.settled ? result : null;
        }
        catch (ArgumentException)
        {
            return null;
        }
    }

    IEnumerator Restore()
    {
        running = true;
        stop = false;
        yield return Call("save.get", Args(new Key { key = SaveKey }));
        if (!Continue()) yield break;
        if (response.json == "null") { StopWith("No completed round is saved."); yield break; }
        var save = JsonUtility.FromJson<SavedRound>(response.json);
        if (string.IsNullOrEmpty(save?.token)) { StopWith("The saved round has no checkpoint."); yield break; }
        yield return Call("channel.restore", Args(new Token { token = save.token }));
        if (!Continue()) yield break;
        StopWith(save.summary);
    }

    void StopWith(string text) { running = false; Message(text); }
}
