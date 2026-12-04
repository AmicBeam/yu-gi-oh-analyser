using System;
using System.Linq;
using Mono.Cecil;

internal static class RemoveLegacyTwins
{
    private static void Main(string[] args)
    {
        var assembly = AssemblyDefinition.ReadAssembly(args[0]);
        var module = assembly.MainModule;
        var legacy = module.Types.SingleOrDefault(type =>
            type.Name == "StandardTwinsExecutor" &&
            type.CustomAttributes.Any(attribute => attribute.AttributeType.Name == "DeckAttribute" &&
                attribute.ConstructorArguments.Count >= 2 &&
                (string)attribute.ConstructorArguments[0].Value == "Twins" &&
                (string)attribute.ConstructorArguments[1].Value == "AI_Twins"));
        if (legacy == null) return;
        if (module.GetTypeReferences().Any(reference => reference.FullName == legacy.FullName))
            throw new InvalidOperationException("The legacy registration is referenced externally.");
        foreach (var type in module.Types.Where(type => type != legacy))
        {
            if (type.BaseType != null && type.BaseType.FullName == legacy.FullName)
                throw new InvalidOperationException("A remaining executor inherits from the legacy bot.");
            foreach (var method in type.Methods.Where(method => method.HasBody))
            {
                if (method.Body.Instructions.Any(instruction =>
                    instruction.Operand is MemberReference reference &&
                    (reference.FullName == legacy.FullName ||
                    (reference.DeclaringType != null && reference.DeclaringType.FullName == legacy.FullName))))
                    throw new InvalidOperationException("A remaining executor calls the legacy bot.");
            }
        }
        module.Types.Remove(legacy);
        assembly.Write(args[1]);
        Console.WriteLine("Removed the Twins / AI_Twins registration.");
    }
}
