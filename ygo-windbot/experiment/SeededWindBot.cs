using System;
using System.IO;
using System.Reflection;

// Build next to the frozen WindBot.exe. Run the single-duel entry point with
// the same card database and deck, after seeding WindBot's random tie-breaks.
internal static class SeededWindBot
{
    private static void Main(string[] args)
    {
        var assembly = Assembly.LoadFrom(Path.Combine(AppDomain.CurrentDomain.BaseDirectory, "WindBot.exe"));
        var config = assembly.GetType("WindBot.Config", true);
        var program = assembly.GetType("WindBot.Program", true);
        config.GetMethod("Load").Invoke(null, new object[] { args });
        program.GetMethod("InitDatas").Invoke(null, new object[] { "cards.cdb" });
        int seed = (int)config.GetMethod("GetInt").Invoke(null, new object[] { "ReplaySeed", 0 });
        const BindingFlags flags = BindingFlags.NonPublic | BindingFlags.Static;
        program.GetField("Rand", flags).SetValue(null, new Random(seed));
        program.GetMethod("RunFromArgs", flags).Invoke(null, null);
    }
}
