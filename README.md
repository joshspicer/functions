# Functions

My collection of various [Azure Functions](https://learn.microsoft.com/en-us/azure/azure-functions/functions-overview).  Sharing to put more functions samples out into the wild!

## Collection

| Name      | Details      |
| ------------- | ------------- |
| [`index`](src/functions/index.ts) | Root function that is terminal-friendly. |
| [`heartbox`](src/functions/heartbox.ts) | A new implementation for my [heartbox](https://joshspicer.com/heartbox) IoT project |
| [`spotify-now-playing`](src/functions/spotifyNowPlaying.ts) | Spotify playback status API at `/api/spotify` ([blog post](https://joshspicer.com/spotify-now-playing-azure/)). |

The Spotify function requires `RefreshToken` and `ClientIdSecret` app settings and uses
the app's `AzureWebJobsStorage` connection (connection string or identity-based
`AzureWebJobsStorage__accountName`). The app's managed identity needs `Storage Blob Data Owner`,
`Storage Queue Data Contributor`, and `Storage Table Data Contributor` roles. The
function caches its Spotify access token in memory and upserts it into the `primary` / `auth`
entity of the `database` table (created if missing). If the cache can't be read or written,
the function logs a warning and still serves the response.

## Build and Deploy

To deploy you'll need an active Azure subscription.  I use the [VS Code extension](https://marketplace.visualstudio.com/items?itemName=ms-azuretools.vscode-azurefunctions) to develop and deploy this project.