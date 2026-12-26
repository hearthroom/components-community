using System;
using Hearthroom.Web;
using UnityEngine;

// One screen, one sentry. Game-core owns checkpoints and the beacon.
public sealed class BeaconRun : MonoBehaviour
{
    [Serializable] class Board { public int x, count; public bool cleared; }
    [Serializable] class Position { public int x; public bool cleared; }
    HearthroomBridge bridge;
    float x = 74, height, velocity, slash, stride;
    int facing = 1;
    bool cleared, lit, busy;
    string notice = "";
    float noticeUntil;
    string Hint => x >= 680
        ? (!cleared ? "Strike the sentry" : lit ? "Mission complete!" : "Call AI for light")
        : lit ? "Beacon lit!" : "Reach the tower";
    void Show(string value)
    {
        notice = value;
        noticeUntil = Time.time + 2;
    }
    GUIStyle text;
    Texture2D backdrop;
    static readonly Color Ink = RGB(0x152039), Cream = RGB(0xffedc1), Gold = RGB(0xffc457);
    static Color RGB(int hex) => new Color32((byte)(hex >> 16), (byte)(hex >> 8), (byte)hex, 255);

    void Start()
    {
        bridge = HearthroomBridge.Open();
        bridge.Changed += Changed;
        busy = true;
        bridge.State(r => {
            busy = false;
            if (r.ok) Restore(r);
            else Show(r.code);
        });
        backdrop = new Texture2D(1, 128, TextureFormat.RGBA32, false);
        for (int i = 0; i < 128; ++i)
            backdrop.SetPixel(0, i, Color.Lerp(RGB(0xfc926b), RGB(0x202955), i / 127f));
        backdrop.wrapMode = TextureWrapMode.Clamp;
        backdrop.Apply(false, true);
    }
    void OnDestroy()
    {
        if (bridge != null) bridge.Changed -= Changed;
        Destroy(backdrop);
    }
    void Changed(Reply r)
    {
        if (r.kind == "state") Restore(r);
    }
    void Restore(Reply r)
    {
        if (string.IsNullOrEmpty(r.state)) return;
        var board = JsonUtility.FromJson<Board>(r.state);
        x = Mathf.Clamp(board.x, 20, 780);
        cleared = board.cleared;
        lit = board.count > 0;
        height = velocity = slash = 0;
    }
    void Loaded(Reply r)
    {
        busy = false;
        if (r.ok) Restore(r);
        Show(r.ok ? "Loaded" : r.code);
    }
    void Record(bool ask)
    {
        busy = true;
        Show(ask ? "Calling..." : "Saving...");
        bridge.Dispatch("record", new Position { x = Mathf.RoundToInt(x), cleared = cleared }, r => {
            if (!r.ok) { busy = false; Show(r.code); return; }
            if (ask) bridge.Ask("aiCollect", reply => {
                busy = false;
                if (reply.ok) lit = JsonUtility.FromJson<Board>(reply.state).count > 0;
                Show(lit ? Hint : reply.code);
                if (lit) ActionInput.Tone(880, 180);
            });
            else bridge.Save(reply => { busy = false; Show(reply.ok ? "Saved" : reply.code); });
        });
    }
    void Update()
    {
        int input = ActionInput.Read(), down = input >> 8;
        if (Time.timeScale == 0 || busy) return;
        if ((down & 64) != 0) { busy = true; bridge.Load(Loaded); return; }
        if ((down & 32) != 0) { Record(false); return; }
        if ((down & 16) != 0 && !lit) { Record(true); return; }
        float dt = Mathf.Min(.05f, Time.deltaTime);
        int dir = ((input & 2) != 0 ? 1 : 0) - (input & 1);
        if (dir != 0) { facing = dir; stride += dt * 16; }
        if ((down & 4) != 0 && height <= 0) { velocity = 440; ActionInput.Tone(580); }
        if ((down & 8) != 0) { slash = .23f; ActionInput.Tone(170, 120); }
        velocity -= 980 * dt;
        height = Mathf.Max(0, height + velocity * dt);
        if (height <= 0) velocity = 0;
        x = Mathf.Clamp(x + dir * 220 * dt, 20, 780);
        slash = Mathf.Max(0, slash - dt);
        if (!cleared && slash > 0 && height < 60 && Mathf.Abs(x-400) < 88 && (400-x)*facing >= 0) {
            cleared = true; Show("Gate clear"); ActionInput.Tone(720);
        }
        if (!cleared && height < 50 && Mathf.Abs(x-400) < 34) x = x < 400 ? 366 : 434;
    }

    static void Box(float x, float y, float w, float h, Color color)
    {
        GUI.color = color;
        GUI.DrawTexture(new Rect(x,y,w,h), Texture2D.whiteTexture);
    }
    void Label(float left,float top,float w,float h,string value,int size, Color color)
    {
        GUI.color = color;
        text.fontSize = size;
        GUI.Label(new Rect(left, top, w, h), value, text);
    }
    void Pad(float x,float y,float w,float h,string value, Color accent)
    {
        Box(x,y,w,h,Ink); Box(x,y,w,3,accent);
        Label(x,y,w,h,value,16,accent);
    }
    void OnGUI()
    {
        if (Event.current.type != EventType.Repaint || backdrop == null) return;
        if (text == null) text = new GUIStyle(GUI.skin.label) { alignment = TextAnchor.MiddleCenter };
        float w = Screen.width, h = Screen.height;
        GUI.color = Color.white;
        GUI.DrawTexture(new Rect(0,0,w,h), backdrop);
        float unit = Mathf.Min(Mathf.Min(w/400,h/260), Mathf.Max(w,h)/800);
        bool compact = ActionInput.Compact;
        if (compact) unit *= .68f;
        float scale = Mathf.Min(w / (compact ? 620 : 800), (h - 144*unit)/245);
        float floor = compact ? h - 119*unit : (h - 30*unit)/2 + scale*84;
        float offset = (w - 800*scale)/2;
        if (offset < 0) offset = Mathf.Clamp(w/2 - x*scale, w-800*scale, 0);
        GUI.matrix = Matrix4x4.TRS(new Vector3(offset,floor,0), Quaternion.identity, Vector3.one*scale);
        // A stepped sun, skyline, parapet and lamp, all drawn with the built-in white texture.
        for(int row=-9;row<=9;row++){
            int half = Mathf.FloorToInt(Mathf.Sqrt(90-row*row))*6;
            Box(576-half, -140+row*6, half*2, 6, Cream);
        }
        for(int i=-4;i<25;i++){
            int tower = 45 + ((i*i+23)*13)%87;
            Box(i*38,-tower,39,tower,RGB(0x58466a));
            Box(i*38+8,-tower-9,16,9,RGB(0x58466a));
            Box(i*38+16,-tower+13,4,8,Gold);
        }
        Box(-500,0,1800,2400,Ink); Box(-500,0,1800,7,RGB(0xe18161));
        for(int i=0;i<16;i++) Box(i*52,10,45,8,RGB(0x353455));
        Box(733,-95,18,95,Ink); Box(716,-123,52,32,Ink);
        Box(723,-118,38,22,lit?Gold:RGB(0x615178)); Box(709,-131,66,8,Ink);
        if(!cleared) {
            Box(378,-44,44,44,Ink); Box(383,-39,34,22,RGB(0xcb425e));
            Box(390,-32,20,6,Cream); Box(395,-56,10,13,Ink);
        }
        float y = -height;
        float foot = Mathf.Sin(stride)*6;
        Box(x-14,y-40,28,31,Ink); Box(x-12,y-49,24,20,RGB(0x3ed4cf));
        Box(x+facing*6-3,y-44,6,8,Ink);
        Box(x-10+foot,y-10,8,10,Ink); Box(x+3-foot,y-10,8,10,Ink);
        Box(x-15,y-30,30,6,Gold); Box(x-(facing>0?34:0),y-27,34,5,Gold);
        if(slash>0) {
            Box(x+(facing>0?14:-78),y-27,64,8,Cream);
            Box(x+facing*69-4,y-38,8,30,Gold);
        }
        GUI.matrix = Matrix4x4.Scale(Vector3.one*unit);
        float right = w/unit, bottom = h/unit;
        Label(8,6,172,44,busy || Time.time < noticeUntil ? notice : Hint,16,Cream);
        Pad(right-210,8,62,40,lit?"LIT":"AI",Gold);
        Pad(right-140,8,62,40,"SAVE",Cream); Pad(right-70,8,62,40,"LOAD",Cream);
        Pad(10,bottom-80,72,68,"<",Cream); Pad(94,bottom-80,72,68,">",Cream);
        Pad(right-166,bottom-80,72,68,"JUMP",RGB(0x6ce5dd));
        Pad(right-82,bottom-80,72,68,"HIT",Gold);
        GUI.matrix = Matrix4x4.identity;
        GUI.color = Color.white;
    }
}
