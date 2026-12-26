using System.Runtime.InteropServices;

namespace Hearthroom.Web
{
    // Read once per Update. Low byte = held, high byte = newly pressed.
    public static class ActionInput
    {
#if UNITY_WEBGL && !UNITY_EDITOR
        [DllImport("__Internal")] static extern int HearthroomInput(int consume);
        [DllImport("__Internal")] static extern void HearthroomTone(int hz, int milliseconds);
        [DllImport("__Internal")] static extern int HearthroomCompact();
        public static bool Compact => HearthroomCompact() != 0;
        public static bool Available => HearthroomInput(0) >= 0;
        public static int Read() => System.Math.Max(0, HearthroomInput(1));
        public static void Tone(int hz, int milliseconds = 100) => HearthroomTone(hz, milliseconds);
#else
        public static bool Compact => false;
        public static bool Available => false;
        public static int Read() => 0;
        public static void Tone(int hz, int milliseconds = 100) {}
#endif
    }
}
