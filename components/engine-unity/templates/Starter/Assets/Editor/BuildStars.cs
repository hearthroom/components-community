using System;
using UnityEditor;
using UnityEditor.Build;
using UnityEditor.WebGL;
using UnityEditor.Build.Reporting;
using UnityEditor.SceneManagement;
using UnityEngine;
using UnityEngine.Rendering;

public static class BuildStars
{
    [MenuItem("Five Stars/Build Web")]
    public static void Build()
    {
        if (EditorUserBuildSettings.activeBuildTarget != BuildTarget.WebGL)
            throw new InvalidOperationException("Switch the active build profile to Web first.");
        const string path = "Assets/FiveStars.unity";
        if (!System.IO.File.Exists(path)) {
            // A newly opened project has an untitled scene that prevents additive loading.
            var current = UnityEngine.SceneManagement.SceneManager.GetActiveScene();
            bool replaceBlank = string.IsNullOrEmpty(current.path);
            if (replaceBlank && (current.isDirty || UnityEngine.SceneManagement.SceneManager.sceneCount != 1))
                throw new InvalidOperationException("Save open scenes before building Five Stars.");
            var scene = EditorSceneManager.NewScene(NewSceneSetup.EmptyScene,
                replaceBlank ? NewSceneMode.Single : NewSceneMode.Additive);
            var camera = new GameObject("Sky", typeof(Camera)).GetComponent<Camera>();
            UnityEngine.SceneManagement.SceneManager.MoveGameObjectToScene(camera.gameObject, scene);
            camera.clearFlags = CameraClearFlags.SolidColor;
            camera.backgroundColor = new Color(.04f, .08f, .16f);
            if (!EditorSceneManager.SaveScene(scene, path)) throw new InvalidOperationException("Cannot save scene");
            if (!replaceBlank) EditorSceneManager.CloseScene(scene, true);
        }
        UserBuildSettings.codeOptimization = WasmCodeOptimization.DiskSizeLTO;
        PlayerSettings.SetIl2CppCodeGeneration(NamedBuildTarget.WebGL, Il2CppCodeGeneration.OptimizeSize);
        PlayerSettings.SetManagedStrippingLevel(NamedBuildTarget.WebGL, ManagedStrippingLevel.High);
        PlayerSettings.WebGL.template = "PROJECT:FiveStars";
        PlayerSettings.WebGL.compressionFormat = WebGLCompressionFormat.Disabled;
        PlayerSettings.WebGL.threadsSupport = false;
        PlayerSettings.WebGL.dataCaching = false;
        PlayerSettings.WebGL.decompressionFallback = false;
        PlayerSettings.SetUseDefaultGraphicsAPIs(BuildTarget.WebGL, false);
        PlayerSettings.SetGraphicsAPIs(BuildTarget.WebGL, new[] { GraphicsDeviceType.OpenGLES3 });
        var result = BuildPipeline.BuildPlayer(new[] { path }, "Build/Stars", BuildTarget.WebGL, BuildOptions.None);
        if (result.summary.result != BuildResult.Succeeded) throw new InvalidOperationException("Web build failed");
    }
}
