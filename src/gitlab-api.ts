import { getPreferenceValues, Cache } from "@vicinae/api";

interface Preferences {
  instanceUrl: string;
  apiKey: string;
  projectIds?: string;
}

export interface GitLabSnippet {
  id: number;
  title: string;
  file_name: string;
  description: string | null;
  visibility: string;
  author: {
    id: number;
    name: string;
    username: string;
    avatar_url: string;
  };
  updated_at: string;
  created_at: string;
  web_url: string;
  raw_url: string;
  project_id?: number;
  files?: Array<{
    path: string;
    raw_url: string;
  }>;
}

export interface GitLabProject {
  id: number;
  name: string;
  name_with_namespace: string;
  path_with_namespace: string;
}

export interface GitLabUser {
  id: number;
  username: string;
  name: string;
  avatar_url: string;
}

class GitLabAPI {
  private instanceUrl: string;
  private apiKey: string;
  private projectIds: number[] | null;
  private cache: Cache;
  private readonly CACHE_TTL = 60 * 60 * 1000; // 1 hour in milliseconds

  constructor() {
    const preferences = getPreferenceValues<Preferences>();
    this.instanceUrl = preferences.instanceUrl.replace(/\/$/, ""); // Remove trailing slash
    this.apiKey = preferences.apiKey;
    this.projectIds = preferences.projectIds
      ? preferences.projectIds
          .split(",")
          .map((id) => Number.parseInt(id.trim()))
          .filter((id) => !Number.isNaN(id))
      : null;
    this.cache = new Cache();
  }

  private async fetchAPI<T>(endpoint: string): Promise<{
    data: T[];
    hasNextPage: boolean;
  }> {
    const url = `${this.instanceUrl}/api/v4${endpoint}`;
    const response = await fetch(url, {
      headers: {
        "PRIVATE-TOKEN": this.apiKey,
      },
    });

    if (!response.ok) {
      throw new Error(
        `GitLab API error: ${response.status} ${response.statusText}`
      );
    }

    const data = await response.json();
    const linkHeader = response.headers.get("link");
    const hasNextPage = linkHeader?.includes('rel="next"') ?? false;

    return {
      data: Array.isArray(data) ? data : [data],
      hasNextPage,
    };
  }

  private async fetchAllPages<T>(
    endpoint: string,
    maxPages = 50
  ): Promise<T[]> {
    const allResults: T[] = [];
    let page = 1;
    const perPage = 100;

    while (page <= maxPages) {
      const separator = endpoint.includes("?") ? "&" : "?";
      const { data, hasNextPage } = await this.fetchAPI<T>(
        `${endpoint}${separator}page=${page}&per_page=${perPage}`
      );

      // Keine Daten mehr gefunden
      if (data.length === 0) {
        break;
      }

      allResults.push(...data);

      // Letzten Seite erreicht (entweder via Link-Header oder weniger Ergebnisse als erwartet)
      if (!hasNextPage || data.length < perPage) {
        break;
      }

      page++;
    }

    return allResults;
  }

  async getUserSnippets(): Promise<GitLabSnippet[]> {
    return this.fetchAllPages<GitLabSnippet>("/snippets");
  }

  async getCurrentUser(): Promise<GitLabUser> {
    const cacheKey = `user-${this.instanceUrl}`;

    const cached = await this.cache.get(cacheKey);
    if (cached) {
      try {
        return JSON.parse(cached) as GitLabUser;
      } catch {
        await this.cache.remove(cacheKey);
      }
    }

    const { data } = await this.fetchAPI<GitLabUser>("/user");
    const user = data[0];

    // Cache user indefinitely
    await this.cache.set(cacheKey, JSON.stringify(user));

    return user;
  }

  async getProjects(): Promise<GitLabProject[]> {
    if (this.projectIds && this.projectIds.length > 0) {
      // Fetch only specified projects
      const projects: GitLabProject[] = [];
      for (const id of this.projectIds) {
        try {
          const { data } = await this.fetchAPI<GitLabProject>(
            `/projects/${id}`
          );
          projects.push(...data);
        } catch (error) {
          console.warn(`Failed to fetch project ${id}:`, error);
        }
      }
      return projects;
    }

    // Fetch all accessible projects
    return this.fetchAllPages<GitLabProject>("/projects?membership=true");
  }

  async getProjectSnippets(projectId: number): Promise<GitLabSnippet[]> {
    try {
      return await this.fetchAllPages<GitLabSnippet>(
        `/projects/${projectId}/snippets`
      );
    } catch (error) {
      // Ignoriere 403 Fehler leise - das bedeutet einfach keine Berechtigung für dieses Projekt
      const is403 = error instanceof Error && error.message.includes("403");
      if (!is403) {
        console.warn(
          `Failed to fetch snippets for project ${projectId}:`,
          error
        );
      }
      return [];
    }
  }

  async getAllSnippets(forceRefresh = false): Promise<GitLabSnippet[]> {
    const cacheKey = `snippets-${this.instanceUrl}-${
      this.projectIds?.join(",") || "all"
    }`;

    if (!forceRefresh) {
      const cached = await this.cache.get(cacheKey);
      if (cached) {
        try {
          return JSON.parse(cached) as GitLabSnippet[];
        } catch {
          // Cache ist korrupt, neu laden
          await this.cache.remove(cacheKey);
        }
      }
    }

    const [userSnippets, projects] = await Promise.all([
      this.getUserSnippets(),
      this.getProjects(),
    ]);

    const projectSnippetsPromises = projects.map((project) =>
      this.getProjectSnippets(project.id)
    );
    const projectSnippetsArrays = await Promise.all(projectSnippetsPromises);

    const allProjectSnippets = projectSnippetsArrays.flat();

    // Merge und dedupliziere Snippets (user snippets können auch in project snippets auftauchen)
    const snippetMap = new Map<string, GitLabSnippet>();

    // Erst user snippets hinzufügen
    for (const snippet of userSnippets) {
      const key = `${snippet.project_id || "user"}-${snippet.id}`;
      snippetMap.set(key, snippet);
    }

    // Dann project snippets, überschreiben aber keine user snippets
    for (const snippet of allProjectSnippets) {
      const key = `${snippet.project_id || "user"}-${snippet.id}`;
      if (!snippetMap.has(key)) {
        snippetMap.set(key, snippet);
      }
    }

    const allSnippets = Array.from(snippetMap.values());

    // Cache the results as JSON string
    await this.cache.set(cacheKey, JSON.stringify(allSnippets));

    return allSnippets;
  }

  async clearCache(): Promise<void> {
    const cacheKey = `snippets-${this.instanceUrl}-${
      this.projectIds?.join(",") || "all"
    }`;
    await this.cache.remove(cacheKey);
  }

  async searchSnippets(
    query: string,
    forceRefresh = false
  ): Promise<GitLabSnippet[]> {
    const allSnippets = await this.getAllSnippets(forceRefresh);
    const lowerQuery = query.toLowerCase();

    return allSnippets.filter((snippet) => {
      const titleMatch = snippet.title?.toLowerCase().includes(lowerQuery);
      const fileNameMatch = snippet.file_name
        ?.toLowerCase()
        .includes(lowerQuery);
      const descriptionMatch = snippet.description
        ?.toLowerCase()
        .includes(lowerQuery);

      return titleMatch || fileNameMatch || descriptionMatch;
    });
  }
}

export default GitLabAPI;
