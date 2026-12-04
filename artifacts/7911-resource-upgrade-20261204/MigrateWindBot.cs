using System;
using System.Collections.Generic;
using System.IO;
using Mono.Cecil;
using Mono.Cecil.Cil;

internal static class MigrateWindBot
{
    private static readonly Dictionary<int, int> Replacements = new Dictionary<int, int>();
    private static readonly Dictionary<int, int> HitCounts = new Dictionary<int, int>();

    public static void Main(string[] args)
    {
        foreach (var row in File.ReadLines(args[2]))
        {
            var values = row.Split('\t');
            int oldCode = Int32.Parse(values[0]);
            int newCode = Int32.Parse(values[1]);
            Replacements.Add(oldCode, newCode);
            for (int index = 0; index < 16; index++)
                Replacements.Add(oldCode * 16 + index, newCode * 16 + index);
        }
        var assembly = AssemblyDefinition.ReadAssembly(args[0]);
        foreach (var type in assembly.MainModule.Types) Update(type);
        assembly.Write(args[1]);
        foreach (var hit in HitCounts)
            Console.WriteLine("{0}: {1}", hit.Key, hit.Value);
    }

    private static void Update(TypeDefinition type)
    {
        foreach (var field in type.Fields)
        {
            if (field.HasConstant && field.Constant is int && Replacements.ContainsKey((int)field.Constant))
                field.Constant = Replace((int)field.Constant);
            if (type.Name.StartsWith("<PrivateImplementationDetails>", StringComparison.Ordinal) &&
                field.InitialValue != null && field.InitialValue.Length % sizeof(int) == 0)
            {
                var data = field.InitialValue;
                for (int offset = 0; offset < data.Length; offset += sizeof(int))
                {
                    int value = BitConverter.ToInt32(data, offset);
                    if (Replacements.ContainsKey(value))
                        Buffer.BlockCopy(BitConverter.GetBytes(Replace(value)), 0, data, offset, sizeof(int));
                }
                field.InitialValue = data;
            }
        }
        foreach (var method in type.Methods)
        {
            if (!method.HasBody) continue;
            foreach (var instruction in method.Body.Instructions)
            {
                if (instruction.OpCode == OpCodes.Ldc_I4 && Replacements.ContainsKey((int)instruction.Operand))
                    instruction.Operand = Replace((int)instruction.Operand);
                if (instruction.OpCode == OpCodes.Ldc_I8)
                {
                    long operand = (long)instruction.Operand;
                    if (operand >= Int32.MinValue && operand <= Int32.MaxValue && Replacements.ContainsKey((int)operand))
                        instruction.Operand = (long)Replace((int)operand);
                }
            }
        }
        foreach (var inner in type.NestedTypes) Update(inner);
    }

    private static int Replace(int previous)
    {
        int count;
        HitCounts.TryGetValue(previous, out count);
        HitCounts[previous] = count + 1;
        return Replacements[previous];
    }
}
