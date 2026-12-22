import { allTracks } from '@/data/tracks';
import type { Track } from '@/data/types';

/**
 * Get the track that contains a given course (by department match + node presence).
 */
export function getTrackForCourse(courseId: string): Track | null {
  for (const track of allTracks) {
    if (track.nodes.some((n) => n.courseId === courseId)) {
      return track;
    }
  }
  return null;
}
