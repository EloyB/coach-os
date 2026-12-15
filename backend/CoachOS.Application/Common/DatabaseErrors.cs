namespace CoachOS.Application.Common;

internal static class DatabaseErrors
{
    /// <summary>
    /// Herkent een PostgreSQL unique violation (SQLSTATE 23505) ergens in de exception-keten.
    /// Bewust via reflectie: de Application-laag kent Npgsql noch EF Core.
    /// </summary>
    public static bool IsUniqueViolation(Exception exception)
    {
        for (var current = exception; current is not null; current = current.InnerException)
        {
            if (current.GetType().GetProperty("SqlState")?.GetValue(current) as string == "23505")
                return true;
        }

        return false;
    }
}
