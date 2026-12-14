# Functions

My collection of various [Azure Functions](https://learn.microsoft.com/en-us/azure/azure-functions/functions-overview).  Sharing to put more functions samples out into the wild!

## Collection

| Name      | Details      |
| ------------- | ------------- |
| [`index`](src/functions/index.ts) | Root function that is terminal-friendly. |
| [`heartbox`](src/functions/heartbox.ts) | A new implementation for my [heartbox](https://joshspicer.com/heartbox) IoT project |
| [`spotify-now-playing`](src/functions/spotifyNowPlaying.ts) | Spotify playback status API at `/api/spotify` ([blog post](https://joshspicer.com/spotify-now-playing-azure/)). |

The Spotify function requires `RefreshToken` and `ClientIdSecret` app settings and uses
the app's `AzureWebJobsStorage` connection. The storage account must contain the
`database` table, and the app's managed identity needs `Storage Blob Data Owner`,
`Storage Queue Data Contributor`, and `Storage Table Data Contributor` roles. The
function stores its cached Spotify access token in the `primary` / `auth` entity.

## Build and Deploy

To deploy you'll need an active Azure subscription.  I use the [VS Code extension](https://marketplace.visualstudio.com/items?itemName=ms-azuretools.vscode-azurefunctions) to develop and deploy this project.