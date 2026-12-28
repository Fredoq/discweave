import { getJson, sendJson } from '../catalog/api/httpClient'

export const followedLabelsApi = {
  load: async () => {
    const response = await getJson<{ labelIds: string[] }>(
      '/api/labels/followed',
    )
    return response?.labelIds ?? []
  },
  setFollowed: (labelId: string, isFollowed: boolean) =>
    sendJson(`/api/labels/${encodeURIComponent(labelId)}/following`, 'PUT', {
      isFollowed,
    }),
}
