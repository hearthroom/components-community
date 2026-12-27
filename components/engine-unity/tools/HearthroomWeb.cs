// Copy to Assets/Editor. The checker never changes scenes, code or editor version.
#if UNITY_EDITOR
using System;
using System.Linq;
using UnityEditor;
using UnityEngine;

public static class HearthroomWeb
{
    const string Menu = "Tools/Hearthroom/";
    const string Settings = "Player Settings > Web > Publishing Settings > ";

    static void RequireWeb()
    {
        if (!Application.unityVersion.StartsWith("6000."))
            throw new InvalidOperationException("HR Web: Open a copy with Unity 6 and Web Build Support (tested on 6000.7.1f1).");
        if (EditorUserBuildSettings.activeBuildTarget != BuildTarget.WebGL)
            throw new InvalidOperationException("HR Web: File > Build Profiles > Web > Switch Platform.");
    }

    [MenuItem(Menu + "Check Web")]
    public static void Check()
    {
        RequireWeb();
        var errors = new System.Collections.Generic.List<string>();
        if (PlayerSettings.WebGL.threadsSupport)
            errors.Add(Settings + "turn off Native C/C++ Multithreading Support after checking plug-ins for thread dependencies.");
        if (PlayerSettings.WebGL.compressionFormat != WebGLCompressionFormat.Disabled)
            errors.Add(Settings + "Compression Format = Disabled.");
        if (PlayerSettings.WebGL.decompressionFallback)
            errors.Add(Settings + "turn off Decompression Fallback.");
        if (PlayerSettings.WebGL.dataCaching)
            errors.Add(Settings + "turn off Data Caching.");
        if (!EditorBuildSettings.scenes.Any(s => s.enabled && System.IO.File.Exists(s.path)))
            errors.Add("File > Build Profiles > Scene List: enable the game's first scene.");
        if (errors.Count != 0)
            throw new InvalidOperationException("HR Web: " + string.Join("\nHR Web: ", errors));
        Debug.Log("HR Web: Settings OK (" + Application.unityVersion + "). Save the project, build into a new empty folder, then run check-web.mjs.");
    }

    [MenuItem(Menu + "Apply Web Packaging Settings")]
    public static void Apply()
    {
        RequireWeb();
        PlayerSettings.WebGL.decompressionFallback = false;
        PlayerSettings.WebGL.compressionFormat = WebGLCompressionFormat.Disabled;
        PlayerSettings.WebGL.dataCaching = false;
        Check();
    }
}
#endif
