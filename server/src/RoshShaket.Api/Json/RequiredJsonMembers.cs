using System.Reflection;
using System.Text.Json.Serialization.Metadata;

namespace RoshShaket.Api.Json;

/// <summary>
/// A missing or null JSON value for a non-nullable reference member fails deserialization.
/// Without this, the handler receives null and throws, and the client sees a 500.
/// </summary>
public static class RequiredJsonMembers
{
    public static void Apply(JsonTypeInfo typeInfo)
    {
        if (typeInfo.Kind != JsonTypeInfoKind.Object)
            return;

        var nullability = new NullabilityInfoContext();
        foreach (var property in typeInfo.Properties)
        {
            if (property.IsRequired || property.IsExtensionData || property.PropertyType.IsValueType)
                continue;

            switch (property.AttributeProvider)
            {
                case ParameterInfo parameter when !parameter.HasDefaultValue && IsNonNullable(nullability, parameter):
                case PropertyInfo member when IsNonNullable(nullability, member):
                    property.IsRequired = true;
                    break;
            }
        }
    }

    private static bool IsNonNullable(NullabilityInfoContext nullability, ParameterInfo parameter)
    {
        try { return nullability.Create(parameter).ReadState == NullabilityState.NotNull; }
        catch (InvalidOperationException) { return false; }
    }

    private static bool IsNonNullable(NullabilityInfoContext nullability, PropertyInfo property)
    {
        try { return nullability.Create(property).ReadState == NullabilityState.NotNull; }
        catch (InvalidOperationException) { return false; }
    }
}
