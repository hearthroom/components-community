using System;
using Hearthroom.Web;
using UnityEngine;

// A simultaneous duel. The turns component owns submission and resolution.
public sealed class TideAndTimber : MonoBehaviour
{
    [Serializable] class Pick { public int rune; }
    HearthroomBridge bridge;
    RoomClient client;
    RoomState room;
    string code = "", note = "";
    bool busy, practice, previousRunInBackground;
    int mine = -1, rival = -1;
    readonly string[] names = { "Ember", "Tide", "Grove" };
    readonly Color[] colors = { Hex(0xff9872), Hex(0x66d9df), Hex(0xbcda7c) };
    static Color Hex(int x) => new Color32((byte)(x >> 16), (byte)(x >> 8), (byte)x, 255);
    static readonly Color White=Hex(0xfff5dc), Ink=Hex(0x0d1930), Panel=Hex(0x203557), Gold=Hex(0xffd182);
    float Scale => Mathf.Min(Screen.width/360f, Screen.height/500f);
    bool Inside => !string.IsNullOrEmpty(room?.code);
    bool Solo => room != null && (!room.available || practice);
    bool Lead => Inside && room.lead.self;
    bool Online => Inside && room.connection=="online";
    bool Playing => Inside && room.turn?.status=="open" && !room.turn.actorLeft;
    RoomMember Other => room?.members == null ? null :
        Array.Find(room.members, m => m.id!=room.self && !m.spectator);
    bool Finished => mine>=0 && rival>=0;
    bool CanPick => !busy && (Solo ? !Finished : Online && Playing && room.turn.canSubmit);

    void Start()
    {
        // A visible room may share the page with another focused game.
        previousRunInBackground=Application.runInBackground;
        Application.runInBackground=true;
        bridge=HearthroomBridge.Open();
        client=new RoomClient(bridge);
        bridge.Changed+=Changed;
        client.Watch(Done);
    }
    void OnDestroy()
    {
        if (bridge==null) return;
        bridge.Changed-=Changed;
        Application.runInBackground=previousRunInBackground;
    }
    void Done(Reply r)
    {
        busy=false;
        if (!r.ok) { note=r.code; return; }
        UpdateRoom(r.room);
    }
    void Changed(Reply r)
    {
        if (r.kind=="pause") {
            Application.runInBackground=!r.flag || previousRunInBackground;
        } else if (r.kind=="room:tap") {
            var pos=new Vector2((r.x-.5f)*Screen.width/Scale+180,(r.y-.5f)*Screen.height/Scale+250);
            Tap(pos);
        } else if (r.kind.StartsWith("room:", StringComparison.Ordinal)) UpdateRoom(r.room);
    }
    void UpdateRoom(RoomState state)
    {
        if (state==null) return;
        room=state;
        if (practice && !Inside) return;
        practice=false;
        mine=rival=-1;
        if (!Inside || room.turn?.status!="resolved" || room.turn.picks==null) return;
        foreach (var pick in room.turn.picks) {
            int k;
            try { k=JsonUtility.FromJson<Pick>(pick.json).rune; } catch { continue; }
            if (k<0 || k>=names.Length) continue;
            if (pick.id==room.self) mine=k;
            else rival=k;
        }
    }

    static readonly Rect Primary=new Rect(24,314,312,52), Left=new Rect(24,384,148,48),
        Right=new Rect(188,384,148,48), Back=new Rect(24,442,312,44);
    static Rect Card(int i) => new Rect(24+i*106,151,100,124);

    // Keep create/join/invite in the browser's actual click, before yielding.
    void Tap(Vector2 p)
    {
        if (room==null || busy || Time.timeScale==0) return;
        note="";
        if (CanPick) {
            for (int i=0;i<3;i++) if (Card(i).Contains(p)) {
                if (Solo) { mine=i; rival=UnityEngine.Random.Range(0,3); }
                else { busy=true; client.Submit(room.turn.stepId,JsonUtility.ToJson(new Pick {rune=i}),Done); }
                return;
            }
        }
        if (Solo) {
            if (Finished && Primary.Contains(p)) mine=rival=-1;
            if (practice && Back.Contains(p)) { practice=false; mine=rival=-1; }
        } else if (!Inside) {
            if (Back.Contains(p)) { practice=true; return; }
            if (Primary.Contains(p)) {
                busy=true;
                if (string.IsNullOrEmpty(room.pending)) client.Create(2,Done);
                else client.Join("",Done);
            } else if (Right.Contains(p) && string.IsNullOrEmpty(room.pending)) {
                if (code.Trim().Length!=10) { note="Enter the 10-character code"; return; }
                busy=true;client.Join(code,Done);
            }
        } else if (Back.Contains(p)) { busy=true;client.Leave(Done); }
        else if (Online) {
            if (Left.Contains(p)) { busy=true;client.Invite(Done); }
            else if (Lead && Other!=null && Right.Contains(p)) { busy=true;client.Pass(Other.id,Done); }
            else if (Lead && Other!=null && !Playing && Primary.Contains(p)) {
                busy=true;client.StartTurn(new[]{room.self,Other.id},Done);
            }
        }
    }

    static void Box(Rect r,Color color)
    {
        GUI.color=color;
        GUI.DrawTexture(r,Texture2D.whiteTexture);
        GUI.color=Color.white;
    }
    GUIStyle style;
    void Label(Rect r,string s,int size,Color color)
    {
        style.fontSize=size;
        style.normal.textColor=color;
        GUI.Label(r,s,style);
    }
    void Line(float y,string s,int size,Color color) => Label(new Rect(5,y,350,32),s,size,color);
    void Button(Rect rect,string s,bool bright=false)
    {
        Box(rect,bright ? Gold : Panel);
        Label(rect,s,16,bright ? Ink : White);
    }
    // Original seven-column pixel illustrations, rendered with the built-in texture.
    static readonly string[][] Icons = {
        new[]{"...#...","...##..","..###..",".####.#","#######","###.###","##...##",".##.##.","..###.."},
        new[]{".......","..####.",".##..##","##....#","##.....","###...#",".######","..####.","......."},
        new[]{"...#...","..###..",".#####.","..###..",".#####.","#######","...#...","...#...","..###.."}
    };
    void Tile(int slot,int rune,string title)
    {
        var r=Card(slot);
        var c=colors[rune];
        Box(r,Panel);
        Box(new Rect(r.x,r.y,r.width,3),c);
        for(int y=0;y<9;y++) for(int x=0;x<7;x++) if(Icons[rune][y][x]=='#')
            Box(new Rect(r.x+29+x*6,r.y+20+y*6,6,6),c);
        Label(new Rect(r.x,r.y+83,100,32),title,16,c);
    }
    void OnGUI()
    {
        if (style==null) style=new GUIStyle(GUI.skin.label){alignment=TextAnchor.MiddleCenter,richText=false};
        float s=Scale;
        GUI.matrix=Matrix4x4.TRS(new Vector3((Screen.width-360*s)/2,(Screen.height-500*s)/2),Quaternion.identity,Vector3.one*s);
        if (room!=null && !Inside && !Solo && string.IsNullOrEmpty(room.pending)) {
            var input=new GUIStyle(GUI.skin.textField){alignment=TextAnchor.MiddleCenter,fontSize=16};
            code=GUI.TextField(Left,code,10,input).ToUpperInvariant();
            if (code.Length==0) Label(Left,"Room code",15,White);
        }
        if (Event.current.type!=EventType.Repaint) return;
        Line(6,Inside ? room.code+"   /   "+room.members.Length+" of 2" : "A DUEL FOR TWO",14,Gold);
        Line(42,"TIDE  &  TIMBER",29,White);
        string status="Ember burns Grove. Tide beats Ember.";
        if (room==null) status="Connecting...";
        else if (Inside && !Online) status=room.connection;
        else if (Finished) status=mine==rival ? "Draw" : (mine+2)%3==rival ? "You win!" : "Rival wins";
        else if (Solo) status="Practice  /  Choose a rune";
        else if (Playing) status=room.turn.submitted ? "Waiting for your rival" : "Choose a rune";
        else if (Inside) status=Other==null ? "Waiting for a friend" : Lead ? "Both players ready" : "Waiting for the lead";
        Line(88,status,17,White);
        Line(116,Inside || Solo ? "Tide > Ember > Grove > Tide" : "Grove drinks Tide.",14,Gold);
        if (Finished) {
            Tile(0,mine,"You");Tile(2,rival,"Rival");
            Line(194,"VS",21,White);
        } else for(int i=0;i<3;i++) Tile(i,i,names[i]);
        Line(276,note!="" ? note : busy ? "..." : Inside ? (Lead ? "You lead" : "Your friend leads") : "",14,Gold);
        if (room==null) return;
        if (Solo) {
            if (Finished) Button(Primary,"Play again",true);
            if (practice) Button(Back,"Back");
        } else if (!Inside) {
            bool pending=!string.IsNullOrEmpty(room.pending);
            Button(Primary,pending ? (room.pending=="rejoin" ? "Reconnect" : "Accept invitation") : "Create room",true);
            if (!pending) Button(Right,"Join");
            Button(Back,"Practice alone");
        } else {
            if (Online && Lead && Other!=null && !Playing) Button(Primary,Finished ? "Play again" : "Start duel",true);
            if (Online) Button(Left,"Invite");
            if (Online && Lead && Other!=null) Button(Right,"Pass lead");
            Button(Back,"Leave room");
        }
        GUI.matrix=Matrix4x4.identity;
    }
}
