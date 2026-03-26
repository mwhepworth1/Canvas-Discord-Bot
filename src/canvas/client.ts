import { createChildLogger } from '../utils/logger.js';
import { CanvasApiError, RateLimitError } from '../utils/errors.js';
import type {
  CanvasAssignment,
  CanvasCourse,
  CanvasUserProfile,
} from './types.js';

const logger = createChildLogger('canvas-client');

export interface CanvasClientOptions {
  baseUrl: string; // e.g. "https://byui.instructure.com"
  accessToken: string;
}

export class CanvasClient {
  private readonly apiBase: string;
  private readonly headers: Record<string, string>;

  constructor(private readonly options: CanvasClientOptions) {
    // Normalize: strip trailing slash, ensure /api/v1
    const base = options.baseUrl.replace(/\/+$/, '');
    this.apiBase = `${base}/api/v1`;
    this.headers = {
      Authorization: `Bearer ${options.accessToken}`,
      Accept: 'application/json',
    };
  }

  /**
   * Make a request to the Canvas API with automatic pagination.
   * Returns all items across all pages.
   */
  private async fetchAllPages<T>(path: string, params?: Record<string, string>): Promise<T[]> {
    const allItems: T[] = [];
    const searchParams = new URLSearchParams({ per_page: '100', ...params });
    let url: string | null = `${this.apiBase}${path}?${searchParams}`;

    while (url) {
      const response = await this.makeRequest(url);
      const items = (await response.json()) as T[];
      allItems.push(...items);
      url = this.parseNextLink(response.headers.get('link'));
    }

    return allItems;
  }

  /**
   * Make a single request with rate limit handling and retries.
   */
  private async makeRequest(url: string, retries = 3): Promise<Response> {
    for (let attempt = 0; attempt <= retries; attempt++) {
      const response = await fetch(url, { headers: this.headers });

      // Rate limited — back off and retry
      if (response.status === 403) {
        const remaining = response.headers.get('x-rate-limit-remaining');
        if (remaining !== null && parseFloat(remaining) <= 0) {
          const retryAfter = Math.pow(2, attempt + 1) * 1000;
          if (attempt < retries) {
            logger.warn(
              { url, retryAfter, attempt },
              'Rate limited by Canvas, backing off',
            );
            await this.sleep(retryAfter);
            continue;
          }
          throw new RateLimitError(retryAfter, this.options.baseUrl);
        }
      }

      if (!response.ok) {
        const body = await response.text().catch(() => 'unknown');
        throw new CanvasApiError(
          `Canvas API returned ${response.status}: ${body}`,
          response.status,
          this.options.baseUrl,
        );
      }

      return response;
    }

    // Should not reach here, but TypeScript requires it
    throw new CanvasApiError('Max retries exceeded', 0, this.options.baseUrl);
  }

  /**
   * Parse the Link header to find the next page URL.
   * Canvas uses: <url>; rel="next", <url>; rel="last", etc.
   */
  private parseNextLink(linkHeader: string | null): string | null {
    if (!linkHeader) return null;

    const links = linkHeader.split(',');
    for (const link of links) {
      const match = link.match(/<([^>]+)>;\s*rel="next"/);
      if (match) return match[1];
    }
    return null;
  }

  private sleep(ms: number): Promise<void> {
    return new Promise((resolve) => setTimeout(resolve, ms));
  }

  // ─── Public API ─────────────────────────────────────────

  /** Verify the API token by fetching the user's profile. */
  async verifyToken(): Promise<CanvasUserProfile> {
    const response = await this.makeRequest(`${this.apiBase}/users/self/profile`);
    return response.json() as Promise<CanvasUserProfile>;
  }

  /** Get all active courses for the current user. */
  async getCourses(): Promise<CanvasCourse[]> {
    return this.fetchAllPages<CanvasCourse>('/courses', {
      enrollment_state: 'active',
      include: 'total_scores',
      'include[]': 'total_scores',
    });
  }

  /** Get assignments for a course. */
  async getAssignments(courseId: number): Promise<CanvasAssignment[]> {
    return this.fetchAllPages<CanvasAssignment>(
      `/courses/${courseId}/assignments`,
      {
        'include[]': 'submission',
        order_by: 'due_at',
      },
    );
  }

  /** Get only upcoming assignments (future due dates). */
  async getUpcomingAssignments(courseId: number): Promise<CanvasAssignment[]> {
    const now = new Date().toISOString();
    return this.fetchAllPages<CanvasAssignment>(
      `/courses/${courseId}/assignments`,
      {
        'include[]': 'submission',
        order_by: 'due_at',
        bucket: 'upcoming',
      },
    );
  }

  /**
   * Validate that a URL points to a Canvas instance by checking the API root.
   * Returns true if valid, false otherwise.
   */
  static async validateCanvasUrl(url: string): Promise<boolean> {
    try {
      const base = url.replace(/\/+$/, '');
      const response = await fetch(`${base}/api/v1/users/self`, {
        method: 'HEAD',
        signal: AbortSignal.timeout(10000),
      });
      // A 401 means the API exists but needs auth — that's valid
      return response.status === 401 || response.ok;
    } catch {
      return false;
    }
  }
}
