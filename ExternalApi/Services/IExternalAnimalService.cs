using ExternalApi.Models;

namespace ExternalApi.Services;

public interface IExternalAnimalService
{
    IReadOnlyCollection<AnimalProfileResponse> List();
    AnimalProfileResponse? Get(Guid id);
}
