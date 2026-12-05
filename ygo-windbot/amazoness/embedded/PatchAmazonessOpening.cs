using System;
using System.IO;
using System.Linq;
using System.Security.Cryptography;
using Mono.Cecil;
using Mono.Cecil.Cil;

public static class PatchAmazonessOpening
{
    private const string OriginalHash = "601afe1f5348e83e4c5d13f40a049491eea1624bc8ec585f903f1de9751b68f2";

    public static void Main(string[] args)
    {
        if (args.Length != 3)
            throw new ArgumentException("Usage: PatchAmazonessOpening ORIGINAL_EXE RULES_DLL OUTPUT_EXE");

        using (var input = File.OpenRead(args[0]))
        using (var sha = SHA256.Create())
        {
            string hash = BitConverter.ToString(sha.ComputeHash(input)).Replace("-", "").ToLowerInvariant();
            if (hash != OriginalHash)
                throw new InvalidOperationException("Expected WindBot.exe from the 2026-12-04 7911 Amazoness archive.");
        }

        using (var assembly = AssemblyDefinition.ReadAssembly(args[0]))
        using (var rules = AssemblyDefinition.ReadAssembly(args[1]))
        {
            var module = assembly.MainModule;
            var executor = module.GetType("WindBot.Game.AI.Decks.RankedAmazoness");
            var method = executor.NestedTypes.Single(type => type.Name.StartsWith("<DecisionContext>", StringComparison.Ordinal))
                .Methods.Single(candidate => candidate.Name == "MoveNext");
            var body = method.Body;
            var initializer = body.Instructions.Single(instruction => instruction.OpCode == OpCodes.Ldstr &&
                (string)instruction.Operand == "" && (instruction.Next.Operand as FieldReference)?.Name == "_openingContext");
            var starters = body.Variables.Single(variable => variable.VariableType.FullName == "WindBot.Game.ClientCard[]");
            var hasOgre = initializer.Previous.Previous.Operand as VariableDefinition;
            if (initializer.Previous.OpCode != OpCodes.Ldloc_2 || hasOgre?.VariableType.FullName != "System.Boolean")
                throw new InvalidOperationException("Unexpected opening context initializer.");
            var getDuel = body.Instructions.Select(instruction => instruction.Operand as MethodReference)
                .First(reference => reference?.Name == "get_Duel");
            var ruleClass = rules.MainModule.GetType("WindBot.Game.AI.Decks.AmazonessOpening");
            var selectRoute = module.ImportReference(ruleClass.Methods.Single(candidate => candidate.Name == "MixedRoute"));
            var stateType = module.ImportReference(rules.MainModule.GetType("WindBot.Game.AI.Decks.AmazonessOpeningState"));
            var state = new FieldDefinition("_mixedOpeningState", FieldAttributes.Private, stateType);
            executor.Fields.Add(state);

            // Replace the empty initializer. The existing one-starter and double-Curse routes still take precedence.
            var il = body.GetILProcessor();
            initializer.OpCode = OpCodes.Ldloc;
            initializer.Operand = starters;
            var loadOgre = il.Create(OpCodes.Ldloc, hasOgre);
            var loadExecutor = il.Create(OpCodes.Ldloc_2);
            var loadDuel = il.Create(OpCodes.Call, getDuel);
            var loadExecutorForField = il.Create(OpCodes.Ldloc_2);
            var loadOpeningState = il.Create(OpCodes.Ldflda, state);
            il.InsertAfter(initializer, loadOgre);
            il.InsertAfter(loadOgre, loadExecutor);
            il.InsertAfter(loadExecutor, loadDuel);
            il.InsertAfter(loadDuel, loadExecutorForField);
            il.InsertAfter(loadExecutorForField, loadOpeningState);
            il.InsertAfter(loadOpeningState, il.Create(OpCodes.Call, selectRoute));

            var onSolved = executor.Methods.Single(candidate => candidate.Name == "OnChainSolved");
            var context = executor.Fields.Single(field => field.Name == "_openingContext");
            var dropRoute = module.ImportReference(ruleClass.Methods.Single(candidate => candidate.Name == "DropInterruptedRoute"));
            var rankedExecutor = executor.BaseType.Resolve();
            var drawPressure = rankedExecutor.Fields.Single(field => field.Name == "_drawPressure");
            var hasDrawPressure = new MethodDefinition("HasResolvedDrawPressure", MethodAttributes.Family, module.TypeSystem.Boolean);
            rankedExecutor.Methods.Add(hasDrawPressure);
            il = hasDrawPressure.Body.GetILProcessor();
            il.Emit(OpCodes.Ldarg_0);
            il.Emit(OpCodes.Ldfld, drawPressure);
            il.Emit(OpCodes.Ret);

            il = onSolved.Body.GetILProcessor();
            var afterBase = onSolved.Body.Instructions.Single(instruction => instruction.OpCode == OpCodes.Ret);
            foreach (var instruction in new[] {
                il.Create(OpCodes.Ldarg_0), il.Create(OpCodes.Call, getDuel),
                il.Create(OpCodes.Ldarg_0), il.Create(OpCodes.Ldflda, context),
                il.Create(OpCodes.Ldarg_0), il.Create(OpCodes.Ldflda, state),
                il.Create(OpCodes.Ldarg_0), il.Create(OpCodes.Call, hasDrawPressure),
                il.Create(OpCodes.Call, dropRoute),
            })
                il.InsertBefore(afterBase, instruction);

            assembly.Write(args[2]);
        }
    }
}
