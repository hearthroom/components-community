using System;
using Hearthroom.Web;
using UnityEngine;

public sealed class FiveStars : MonoBehaviour
{
    [Serializable] class Empty {}
    [Serializable] class Board { public int count; }
    HearthroomBridge bridge;
    Texture2D star;
    int count;
    bool busy;
    string note = "";

    [RuntimeInitializeOnLoadMethod(RuntimeInitializeLoadType.BeforeSceneLoad)]
    static void Boot()
    {
        var receiver = HearthroomBridge.Open();
        if (RoomClient.IsRoomGame) receiver.gameObject.AddComponent<TideAndTimber>();
        else if (ActionInput.Available) receiver.gameObject.AddComponent<BeaconRun>();
        else receiver.gameObject.AddComponent<FiveStars>();
    }

    void Start()
    {
        star = DrawStar();
        bridge = HearthroomBridge.Open();
        bridge.Changed += Changed;
        bridge.State(Done);
    }
    void OnDestroy()
    {
        if (bridge != null) bridge.Changed -= Changed;
        if (star != null) Destroy(star);
    }

    // Fold the angle into one half of a point and measure against its straight edge.
    static Texture2D DrawStar()
    {
        const int size = 128;
        const float outer = 61f, inner = 29f, angle = Mathf.PI / 5;
        float slope = (outer / inner - Mathf.Cos(angle)) / Mathf.Sin(angle);
        var texture = new Texture2D(size, size, TextureFormat.RGBA32, true);
        var pixels = new Color32[size * size];
        for (int i = 0; i < pixels.Length; i++) {
            float x = i % size + .5f - size / 2f, y = i / size + .5f - size / 2f;
            float a = Mathf.Abs(Mathf.Repeat(Mathf.Atan2(x, y) + angle, 2 * angle) - angle);
            float r = Mathf.Sqrt(x*x + y*y);
            float edge = outer - r * (Mathf.Cos(a) + slope * Mathf.Sin(a));
            pixels[i] = new Color(1, 1, 1, Mathf.Clamp01(.5f + edge / 2.5f));
        }
        texture.SetPixels32(pixels);
        texture.Apply(true, true);
        return texture;
    }
    void Changed(Reply packet)
    {
        if (!string.IsNullOrEmpty(packet.state)) count = JsonUtility.FromJson<Board>(packet.state).count;
    }
    void Done(Reply reply)
    {
        busy = false;
        Changed(reply);
        note = reply.ok ? (count == 5 ? "All five stars are lit!" : "Ready") : reply.code;
    }

    void OnGUI()
    {
        float scale = Mathf.Min(Screen.width / 360f, Screen.height / 420f);
        GUI.matrix = Matrix4x4.TRS(new Vector3((Screen.width-360*scale)/2, (Screen.height-420*scale)/2), Quaternion.identity, Vector3.one * scale);
        var title = new GUIStyle(GUI.skin.label) { alignment = TextAnchor.MiddleCenter, fontSize = 23 };
        var button = new GUIStyle(GUI.skin.button) { fontSize = 17 };
        GUI.Label(new Rect(0, 10, 360, 46), "FIVE STARS    " + count + " / 5", title);
        for (int i = 0; i < 5; i++) {
            GUI.color = i < count ? new Color(1f, .82f, .27f) : new Color(.25f, .36f, .50f);
            float x = 36 + i * 62, y = 85 + (i % 2) * 20;
            GUI.DrawTexture(new Rect(x-5, y-18, 50, 50), star);
        }
        GUI.color = Color.white;
        GUI.enabled = !busy && count < 5;
        if (GUI.Button(new Rect(25, 155, 310, 55), "Light a star", button)) {
            busy = true;
            bridge.Dispatch("collect", new Empty(), Done);
        }
        if (GUI.Button(new Rect(25, 218, 310, 55), "Ask AI to light one", button)) {
            busy = true;
            bridge.Ask("aiCollect", Done);
        }
        GUI.enabled = !busy;
        if (GUI.Button(new Rect(25, 281, 151, 55), "Save", button)) {
            busy = true;
            bridge.Save(reply => { Done(reply); if (reply.ok) note = "Saved"; });
        }
        if (GUI.Button(new Rect(184, 281, 151, 55), "Load", button)) {
            busy = true;
            bridge.Load(Done);
        }
        GUI.enabled = true;
        title.fontSize = 16;
        GUI.Label(new Rect(10, 350, 340, 50), busy ? "..." : note, title);
    }
}
