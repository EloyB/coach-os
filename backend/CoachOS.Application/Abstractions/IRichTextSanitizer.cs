namespace CoachOS.Application.Abstractions;

public interface IRichTextSanitizer
{
    /// <summary>Houdt enkel de opmaak van de rich text editor over; al de rest wordt verwijderd.</summary>
    string Sanitize(string html);
}
