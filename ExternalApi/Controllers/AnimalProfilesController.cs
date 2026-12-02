using ExternalApi.Models;
using ExternalApi.Services;
using Microsoft.AspNetCore.Mvc;

namespace ExternalApi.Controllers;

/// <summary>Demonstrates MVC controller endpoints for public animal profiles.</summary>
[ApiController]
[Route("api/external/mvc/animals")]
public sealed class AnimalProfilesController(IExternalAnimalService animalService) : ControllerBase
{
    /// <summary>Lists public animal profiles.</summary>
    [HttpGet]
    [ProducesResponseType<IReadOnlyCollection<AnimalProfileResponse>>(StatusCodes.Status200OK)]
    public ActionResult<IReadOnlyCollection<AnimalProfileResponse>> GetAll() =>
        Ok(animalService.List());

    /// <summary>Gets a public animal profile by its identifier.</summary>
    [HttpGet("{animalId:guid}")]
    [ProducesResponseType<AnimalProfileResponse>(StatusCodes.Status200OK)]
    [ProducesResponseType(StatusCodes.Status404NotFound)]
    public ActionResult<AnimalProfileResponse> GetById(Guid animalId)
    {
        var profile = animalService.Get(animalId);
        return profile is null ? NotFound() : Ok(profile);
    }
}
