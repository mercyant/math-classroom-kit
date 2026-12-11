// 由 工具/build_student_profiles.py 自動產出之三班無姓名對戰程度基準表（段考＋掃描卷＋已匯入數位測驗）。
// 嚴格只存班級代碼＋座號，絕不儲存學生姓名。
import type { DuelTier } from './duel-match';

export interface DuelStudentBase {
  className: '909' | '806' | '815';
  grade: 8 | 9;
  seat: number;
  key: string;
  score: number;
  tier: DuelTier;
  midterm1: number | null;
  midterm2: number | null;
  scanScore: number | null;
  digitalScore: number | null;
  weakUnits: string[];
}

export const DUEL_ROSTER: Record<'909' | '806' | '815', DuelStudentBase[]> = {
  "909": [
    {
      "className": "909",
      "grade": 9,
      "seat": 1,
      "key": "909-01",
      "score": 87.2,
      "tier": "S",
      "midterm1": 83.0,
      "midterm2": null,
      "scanScore": 90,
      "digitalScore": null,
      "weakUnits": [
        "B1"
      ]
    },
    {
      "className": "909",
      "grade": 9,
      "seat": 2,
      "key": "909-02",
      "score": 32.0,
      "tier": "C",
      "midterm1": 50.0,
      "midterm2": null,
      "scanScore": 20,
      "digitalScore": null,
      "weakUnits": [
        "B2",
        "B3"
      ]
    },
    {
      "className": "909",
      "grade": 9,
      "seat": 3,
      "key": "909-03",
      "score": 45.2,
      "tier": "C",
      "midterm1": 53.0,
      "midterm2": null,
      "scanScore": 40,
      "digitalScore": null,
      "weakUnits": [
        "B3",
        "B1"
      ]
    },
    {
      "className": "909",
      "grade": 9,
      "seat": 4,
      "key": "909-04",
      "score": 57.8,
      "tier": "B",
      "midterm1": 62.0,
      "midterm2": null,
      "scanScore": 55,
      "digitalScore": null,
      "weakUnits": [
        "B3",
        "B2"
      ]
    },
    {
      "className": "909",
      "grade": 9,
      "seat": 5,
      "key": "909-05",
      "score": 52.2,
      "tier": "B",
      "midterm1": 48.0,
      "midterm2": null,
      "scanScore": 55,
      "digitalScore": null,
      "weakUnits": [
        "B2",
        "B3"
      ]
    },
    {
      "className": "909",
      "grade": 9,
      "seat": 6,
      "key": "909-06",
      "score": 55.8,
      "tier": "B",
      "midterm1": 57.0,
      "midterm2": null,
      "scanScore": 55,
      "digitalScore": null,
      "weakUnits": [
        "B3",
        "B1"
      ]
    },
    {
      "className": "909",
      "grade": 9,
      "seat": 7,
      "key": "909-07",
      "score": 70.0,
      "tier": "A",
      "midterm1": 70.0,
      "midterm2": null,
      "scanScore": 70,
      "digitalScore": null,
      "weakUnits": [
        "B1",
        "B3"
      ]
    },
    {
      "className": "909",
      "grade": 9,
      "seat": 8,
      "key": "909-08",
      "score": 59.8,
      "tier": "B",
      "midterm1": 52.0,
      "midterm2": null,
      "scanScore": 65,
      "digitalScore": null,
      "weakUnits": [
        "B3",
        "B2"
      ]
    },
    {
      "className": "909",
      "grade": 9,
      "seat": 9,
      "key": "909-09",
      "score": 92.4,
      "tier": "S",
      "midterm1": 96.0,
      "midterm2": null,
      "scanScore": 90,
      "digitalScore": null,
      "weakUnits": [
        "B2"
      ]
    },
    {
      "className": "909",
      "grade": 9,
      "seat": 10,
      "key": "909-10",
      "score": 55.4,
      "tier": "B",
      "midterm1": 41.0,
      "midterm2": null,
      "scanScore": 65,
      "digitalScore": null,
      "weakUnits": [
        "B1",
        "B2"
      ]
    },
    {
      "className": "909",
      "grade": 9,
      "seat": 11,
      "key": "909-11",
      "score": 51.6,
      "tier": "C",
      "midterm1": 54.0,
      "midterm2": null,
      "scanScore": 50,
      "digitalScore": null,
      "weakUnits": [
        "B3",
        "B1"
      ]
    },
    {
      "className": "909",
      "grade": 9,
      "seat": 12,
      "key": "909-12",
      "score": 88.8,
      "tier": "S",
      "midterm1": 87.0,
      "midterm2": null,
      "scanScore": 90,
      "digitalScore": null,
      "weakUnits": [
        "B1"
      ]
    },
    {
      "className": "909",
      "grade": 9,
      "seat": 13,
      "key": "909-13",
      "score": 18.4,
      "tier": "C",
      "midterm1": 16.0,
      "midterm2": null,
      "scanScore": 20,
      "digitalScore": null,
      "weakUnits": [
        "B1",
        "B2"
      ]
    },
    {
      "className": "909",
      "grade": 9,
      "seat": 15,
      "key": "909-15",
      "score": 70.2,
      "tier": "A",
      "midterm1": 63.0,
      "midterm2": null,
      "scanScore": 75,
      "digitalScore": null,
      "weakUnits": [
        "B2"
      ]
    },
    {
      "className": "909",
      "grade": 9,
      "seat": 16,
      "key": "909-16",
      "score": 41.2,
      "tier": "C",
      "midterm1": 28.0,
      "midterm2": null,
      "scanScore": 50,
      "digitalScore": null,
      "weakUnits": [
        "B1",
        "B2"
      ]
    },
    {
      "className": "909",
      "grade": 9,
      "seat": 17,
      "key": "909-17",
      "score": 57.8,
      "tier": "B",
      "midterm1": 77.0,
      "midterm2": null,
      "scanScore": 45,
      "digitalScore": null,
      "weakUnits": [
        "B3",
        "B1"
      ]
    },
    {
      "className": "909",
      "grade": 9,
      "seat": 18,
      "key": "909-18",
      "score": 32.2,
      "tier": "C",
      "midterm1": 28.0,
      "midterm2": null,
      "scanScore": 35,
      "digitalScore": null,
      "weakUnits": [
        "B1",
        "B2"
      ]
    },
    {
      "className": "909",
      "grade": 9,
      "seat": 19,
      "key": "909-19",
      "score": 67.0,
      "tier": "B",
      "midterm1": 70.0,
      "midterm2": null,
      "scanScore": 65,
      "digitalScore": null,
      "weakUnits": [
        "B3",
        "B4"
      ]
    },
    {
      "className": "909",
      "grade": 9,
      "seat": 20,
      "key": "909-20",
      "score": 69.0,
      "tier": "B",
      "midterm1": 75.0,
      "midterm2": null,
      "scanScore": 65,
      "digitalScore": null,
      "weakUnits": [
        "B4"
      ]
    },
    {
      "className": "909",
      "grade": 9,
      "seat": 21,
      "key": "909-21",
      "score": 89.2,
      "tier": "S",
      "midterm1": 88.0,
      "midterm2": null,
      "scanScore": 90,
      "digitalScore": null,
      "weakUnits": [
        "B3"
      ]
    },
    {
      "className": "909",
      "grade": 9,
      "seat": 22,
      "key": "909-22",
      "score": 82.2,
      "tier": "S",
      "midterm1": 78.0,
      "midterm2": null,
      "scanScore": 85,
      "digitalScore": null,
      "weakUnits": [
        "B4"
      ]
    },
    {
      "className": "909",
      "grade": 9,
      "seat": 23,
      "key": "909-23",
      "score": 64.6,
      "tier": "B",
      "midterm1": 49.0,
      "midterm2": null,
      "scanScore": 75,
      "digitalScore": null,
      "weakUnits": [
        "B2",
        "B4"
      ]
    },
    {
      "className": "909",
      "grade": 9,
      "seat": 24,
      "key": "909-24",
      "score": 72.0,
      "tier": "A",
      "midterm1": 75.0,
      "midterm2": null,
      "scanScore": 70,
      "digitalScore": null,
      "weakUnits": [
        "B2",
        "B3"
      ]
    },
    {
      "className": "909",
      "grade": 9,
      "seat": 25,
      "key": "909-25",
      "score": 88.2,
      "tier": "S",
      "midterm1": 93.0,
      "midterm2": null,
      "scanScore": 85,
      "digitalScore": null,
      "weakUnits": [
        "B2"
      ]
    },
    {
      "className": "909",
      "grade": 9,
      "seat": 26,
      "key": "909-26",
      "score": 73.6,
      "tier": "A",
      "midterm1": 79.0,
      "midterm2": null,
      "scanScore": 70,
      "digitalScore": null,
      "weakUnits": [
        "B2",
        "B3"
      ]
    }
  ],
  "806": [
    {
      "className": "806",
      "grade": 8,
      "seat": 1,
      "key": "806-01",
      "score": 76.3,
      "tier": "A",
      "midterm1": 87.0,
      "midterm2": 77,
      "scanScore": 69,
      "digitalScore": null,
      "weakUnits": [
        "3-1",
        "2-3"
      ]
    },
    {
      "className": "806",
      "grade": 8,
      "seat": 2,
      "key": "806-02",
      "score": 40.0,
      "tier": "C",
      "midterm1": 46.0,
      "midterm2": 31,
      "scanScore": 44,
      "digitalScore": null,
      "weakUnits": [
        "2-2",
        "3-1",
        "2-3",
        "3-2"
      ]
    },
    {
      "className": "806",
      "grade": 8,
      "seat": 3,
      "key": "806-03",
      "score": 77.2,
      "tier": "A",
      "midterm1": 80.0,
      "midterm2": 80,
      "scanScore": 73,
      "digitalScore": null,
      "weakUnits": [
        "3-1"
      ]
    },
    {
      "className": "806",
      "grade": 8,
      "seat": 4,
      "key": "806-04",
      "score": 75.4,
      "tier": "A",
      "midterm1": 76.0,
      "midterm2": 56,
      "scanScore": 92,
      "digitalScore": null,
      "weakUnits": []
    },
    {
      "className": "806",
      "grade": 8,
      "seat": 5,
      "key": "806-05",
      "score": 52.0,
      "tier": "B",
      "midterm1": 68.0,
      "midterm2": 52,
      "scanScore": 42,
      "digitalScore": null,
      "weakUnits": [
        "3-1",
        "2-2",
        "2-3",
        "3-2"
      ]
    },
    {
      "className": "806",
      "grade": 8,
      "seat": 6,
      "key": "806-06",
      "score": 87.9,
      "tier": "S",
      "midterm1": 96.0,
      "midterm2": 74,
      "scanScore": 95,
      "digitalScore": null,
      "weakUnits": []
    },
    {
      "className": "806",
      "grade": 8,
      "seat": 7,
      "key": "806-07",
      "score": 90.5,
      "tier": "S",
      "midterm1": 99.0,
      "midterm2": 94,
      "scanScore": 82,
      "digitalScore": null,
      "weakUnits": [
        "3-1"
      ]
    },
    {
      "className": "806",
      "grade": 8,
      "seat": 8,
      "key": "806-08",
      "score": 91.7,
      "tier": "S",
      "midterm1": 98.0,
      "midterm2": 88,
      "scanScore": 91,
      "digitalScore": null,
      "weakUnits": [
        "3-1"
      ]
    },
    {
      "className": "806",
      "grade": 8,
      "seat": 9,
      "key": "806-09",
      "score": 48.8,
      "tier": "C",
      "midterm1": 41.0,
      "midterm2": 38,
      "scanScore": 63,
      "digitalScore": null,
      "weakUnits": [
        "3-2",
        "2-3"
      ]
    },
    {
      "className": "806",
      "grade": 8,
      "seat": 10,
      "key": "806-10",
      "score": 28.5,
      "tier": "C",
      "midterm1": 32.0,
      "midterm2": 26,
      "scanScore": null,
      "digitalScore": null,
      "weakUnits": []
    },
    {
      "className": "806",
      "grade": 8,
      "seat": 11,
      "key": "806-11",
      "score": 86.9,
      "tier": "S",
      "midterm1": 95.0,
      "midterm2": 89,
      "scanScore": 80,
      "digitalScore": null,
      "weakUnits": [
        "3-2"
      ]
    },
    {
      "className": "806",
      "grade": 8,
      "seat": 12,
      "key": "806-12",
      "score": 79.5,
      "tier": "A",
      "midterm1": 82.0,
      "midterm2": 76,
      "scanScore": 81,
      "digitalScore": null,
      "weakUnits": [
        "3-2"
      ]
    },
    {
      "className": "806",
      "grade": 8,
      "seat": 13,
      "key": "806-13",
      "score": 83.6,
      "tier": "S",
      "midterm1": 91.0,
      "midterm2": 80,
      "scanScore": 82,
      "digitalScore": null,
      "weakUnits": [
        "3-1"
      ]
    },
    {
      "className": "806",
      "grade": 8,
      "seat": 14,
      "key": "806-14",
      "score": 83.8,
      "tier": "S",
      "midterm1": 89.0,
      "midterm2": 73,
      "scanScore": 90,
      "digitalScore": null,
      "weakUnits": []
    },
    {
      "className": "806",
      "grade": 8,
      "seat": 15,
      "key": "806-15",
      "score": 72.0,
      "tier": "A",
      "midterm1": 74.0,
      "midterm2": 73,
      "scanScore": 70,
      "digitalScore": null,
      "weakUnits": [
        "3-1",
        "2-3",
        "2-2"
      ]
    },
    {
      "className": "806",
      "grade": 8,
      "seat": 16,
      "key": "806-16",
      "score": 29.6,
      "tier": "C",
      "midterm1": 29.0,
      "midterm2": 33,
      "scanScore": 27,
      "digitalScore": null,
      "weakUnits": [
        "3-2",
        "2-2",
        "2-3",
        "3-1"
      ]
    },
    {
      "className": "806",
      "grade": 8,
      "seat": 17,
      "key": "806-17",
      "score": 44.2,
      "tier": "C",
      "midterm1": 59.0,
      "midterm2": 50,
      "scanScore": 30,
      "digitalScore": null,
      "weakUnits": [
        "3-2",
        "2-3",
        "2-2"
      ]
    },
    {
      "className": "806",
      "grade": 8,
      "seat": 18,
      "key": "806-18",
      "score": 71.2,
      "tier": "A",
      "midterm1": 88.0,
      "midterm2": 71,
      "scanScore": 61,
      "digitalScore": null,
      "weakUnits": [
        "2-2",
        "2-3",
        "3-2"
      ]
    },
    {
      "className": "806",
      "grade": 8,
      "seat": 19,
      "key": "806-19",
      "score": 38.8,
      "tier": "C",
      "midterm1": 33.0,
      "midterm2": 37,
      "scanScore": 44,
      "digitalScore": null,
      "weakUnits": [
        "3-2",
        "2-2",
        "2-3",
        "3-1"
      ]
    },
    {
      "className": "806",
      "grade": 8,
      "seat": 20,
      "key": "806-20",
      "score": 79.8,
      "tier": "A",
      "midterm1": 97.0,
      "midterm2": 72,
      "scanScore": 76,
      "digitalScore": null,
      "weakUnits": [
        "3-2"
      ]
    },
    {
      "className": "806",
      "grade": 8,
      "seat": 21,
      "key": "806-21",
      "score": 75.4,
      "tier": "A",
      "midterm1": 71.0,
      "midterm2": 55,
      "scanScore": 96,
      "digitalScore": null,
      "weakUnits": []
    },
    {
      "className": "806",
      "grade": 8,
      "seat": 22,
      "key": "806-22",
      "score": 72.0,
      "tier": "A",
      "midterm1": 86.0,
      "midterm2": 63,
      "scanScore": 71,
      "digitalScore": null,
      "weakUnits": [
        "3-1",
        "2-2",
        "2-3"
      ]
    },
    {
      "className": "806",
      "grade": 8,
      "seat": 23,
      "key": "806-23",
      "score": 32.1,
      "tier": "C",
      "midterm1": 25.0,
      "midterm2": 51,
      "scanScore": 20,
      "digitalScore": null,
      "weakUnits": [
        "2-2",
        "2-3",
        "3-2",
        "3-1"
      ]
    },
    {
      "className": "806",
      "grade": 8,
      "seat": 24,
      "key": "806-24",
      "score": 96.3,
      "tier": "S",
      "midterm1": 96.0,
      "midterm2": 97,
      "scanScore": 96,
      "digitalScore": null,
      "weakUnits": []
    },
    {
      "className": "806",
      "grade": 8,
      "seat": 25,
      "key": "806-25",
      "score": 71.7,
      "tier": "A",
      "midterm1": 82.0,
      "midterm2": 65,
      "scanScore": 71,
      "digitalScore": null,
      "weakUnits": [
        "3-2",
        "2-3"
      ]
    },
    {
      "className": "806",
      "grade": 8,
      "seat": 26,
      "key": "806-26",
      "score": 92.0,
      "tier": "S",
      "midterm1": 95.0,
      "midterm2": 84,
      "scanScore": 97,
      "digitalScore": null,
      "weakUnits": []
    },
    {
      "className": "806",
      "grade": 8,
      "seat": 27,
      "key": "806-27",
      "score": 58.5,
      "tier": "B",
      "midterm1": 70.0,
      "midterm2": 53,
      "scanScore": 56,
      "digitalScore": null,
      "weakUnits": [
        "2-2",
        "2-3",
        "3-1"
      ]
    },
    {
      "className": "806",
      "grade": 8,
      "seat": 28,
      "key": "806-28",
      "score": 62.1,
      "tier": "B",
      "midterm1": 82.0,
      "midterm2": 63,
      "scanScore": 49,
      "digitalScore": null,
      "weakUnits": [
        "2-2",
        "2-3",
        "3-1",
        "3-2"
      ]
    }
  ],
  "815": [
    {
      "className": "815",
      "grade": 8,
      "seat": 1,
      "key": "815-01",
      "score": 28.2,
      "tier": "C",
      "midterm1": 36.0,
      "midterm2": 40,
      "scanScore": 13,
      "digitalScore": null,
      "weakUnits": [
        "2-2",
        "3-1",
        "3-2",
        "2-3"
      ]
    },
    {
      "className": "815",
      "grade": 8,
      "seat": 2,
      "key": "815-02",
      "score": 73.9,
      "tier": "A",
      "midterm1": 87.0,
      "midterm2": 61,
      "scanScore": 77,
      "digitalScore": null,
      "weakUnits": [
        "2-2"
      ]
    },
    {
      "className": "815",
      "grade": 8,
      "seat": 3,
      "key": "815-03",
      "score": 73.5,
      "tier": "A",
      "midterm1": 72.0,
      "midterm2": 66,
      "scanScore": 81,
      "digitalScore": null,
      "weakUnits": [
        "2-2",
        "2-3"
      ]
    },
    {
      "className": "815",
      "grade": 8,
      "seat": 4,
      "key": "815-04",
      "score": 90.7,
      "tier": "S",
      "midterm1": 90.0,
      "midterm2": 84,
      "scanScore": 97,
      "digitalScore": null,
      "weakUnits": []
    },
    {
      "className": "815",
      "grade": 8,
      "seat": 5,
      "key": "815-05",
      "score": 89.0,
      "tier": "S",
      "midterm1": 87.0,
      "midterm2": 87,
      "scanScore": 92,
      "digitalScore": null,
      "weakUnits": []
    },
    {
      "className": "815",
      "grade": 8,
      "seat": 6,
      "key": "815-06",
      "score": 86.0,
      "tier": "S",
      "midterm1": 86.0,
      "midterm2": 93,
      "scanScore": 80,
      "digitalScore": null,
      "weakUnits": []
    },
    {
      "className": "815",
      "grade": 8,
      "seat": 7,
      "key": "815-07",
      "score": 66.8,
      "tier": "B",
      "midterm1": 91.0,
      "midterm2": 63,
      "scanScore": 55,
      "digitalScore": null,
      "weakUnits": [
        "3-1",
        "3-2",
        "2-2",
        "2-3"
      ]
    },
    {
      "className": "815",
      "grade": 8,
      "seat": 8,
      "key": "815-08",
      "score": 91.0,
      "tier": "S",
      "midterm1": 99.0,
      "midterm2": 84,
      "scanScore": 92,
      "digitalScore": null,
      "weakUnits": []
    },
    {
      "className": "815",
      "grade": 8,
      "seat": 9,
      "key": "815-09",
      "score": 87.6,
      "tier": "S",
      "midterm1": 96.0,
      "midterm2": 80,
      "scanScore": 89,
      "digitalScore": null,
      "weakUnits": [
        "3-1"
      ]
    },
    {
      "className": "815",
      "grade": 8,
      "seat": 10,
      "key": "815-10",
      "score": 61.8,
      "tier": "B",
      "midterm1": 82.0,
      "midterm2": 61,
      "scanScore": 50,
      "digitalScore": null,
      "weakUnits": [
        "3-1",
        "2-3",
        "3-2",
        "2-2"
      ]
    },
    {
      "className": "815",
      "grade": 8,
      "seat": 11,
      "key": "815-11",
      "score": 60.0,
      "tier": "B",
      "midterm1": 49.0,
      "midterm2": 61,
      "scanScore": 66,
      "digitalScore": null,
      "weakUnits": [
        "3-2",
        "2-3",
        "3-1"
      ]
    },
    {
      "className": "815",
      "grade": 8,
      "seat": 12,
      "key": "815-12",
      "score": 74.8,
      "tier": "A",
      "midterm1": 84.0,
      "midterm2": 68,
      "scanScore": 75,
      "digitalScore": null,
      "weakUnits": [
        "3-1"
      ]
    },
    {
      "className": "815",
      "grade": 8,
      "seat": 13,
      "key": "815-13",
      "score": 72.5,
      "tier": "A",
      "midterm1": 90.0,
      "midterm2": 64,
      "scanScore": 69,
      "digitalScore": null,
      "weakUnits": [
        "2-3",
        "3-1"
      ]
    },
    {
      "className": "815",
      "grade": 8,
      "seat": 14,
      "key": "815-14",
      "score": 49.9,
      "tier": "C",
      "midterm1": 58.0,
      "midterm2": 60,
      "scanScore": 36,
      "digitalScore": null,
      "weakUnits": [
        "3-2",
        "2-2",
        "3-1",
        "2-3"
      ]
    },
    {
      "className": "815",
      "grade": 8,
      "seat": 15,
      "key": "815-15",
      "score": 35.1,
      "tier": "C",
      "midterm1": 43.0,
      "midterm2": 33,
      "scanScore": 32,
      "digitalScore": null,
      "weakUnits": [
        "3-2",
        "3-1",
        "2-3",
        "2-2"
      ]
    },
    {
      "className": "815",
      "grade": 8,
      "seat": 16,
      "key": "815-16",
      "score": 82.4,
      "tier": "S",
      "midterm1": 90.0,
      "midterm2": 58,
      "scanScore": 99,
      "digitalScore": null,
      "weakUnits": []
    },
    {
      "className": "815",
      "grade": 8,
      "seat": 17,
      "key": "815-17",
      "score": 89.2,
      "tier": "S",
      "midterm1": 96.0,
      "midterm2": 96,
      "scanScore": 79,
      "digitalScore": null,
      "weakUnits": [
        "3-2"
      ]
    },
    {
      "className": "815",
      "grade": 8,
      "seat": 18,
      "key": "815-18",
      "score": 55.5,
      "tier": "B",
      "midterm1": 51.0,
      "midterm2": 42,
      "scanScore": 70,
      "digitalScore": null,
      "weakUnits": [
        "3-1"
      ]
    },
    {
      "className": "815",
      "grade": 8,
      "seat": 19,
      "key": "815-19",
      "score": 83.3,
      "tier": "S",
      "midterm1": 92.0,
      "midterm2": 74,
      "scanScore": 86,
      "digitalScore": null,
      "weakUnits": [
        "2-2",
        "3-1"
      ]
    },
    {
      "className": "815",
      "grade": 8,
      "seat": 20,
      "key": "815-20",
      "score": 91.0,
      "tier": "S",
      "midterm1": 90.0,
      "midterm2": 86,
      "scanScore": 96,
      "digitalScore": null,
      "weakUnits": []
    },
    {
      "className": "815",
      "grade": 8,
      "seat": 21,
      "key": "815-21",
      "score": 59.0,
      "tier": "B",
      "midterm1": 50.0,
      "midterm2": 46,
      "scanScore": 76,
      "digitalScore": null,
      "weakUnits": [
        "3-2",
        "2-2"
      ]
    },
    {
      "className": "815",
      "grade": 8,
      "seat": 22,
      "key": "815-22",
      "score": 87.0,
      "tier": "S",
      "midterm1": 86.0,
      "midterm2": 73,
      "scanScore": 100,
      "digitalScore": null,
      "weakUnits": []
    },
    {
      "className": "815",
      "grade": 8,
      "seat": 23,
      "key": "815-23",
      "score": 69.3,
      "tier": "B",
      "midterm1": 86.0,
      "midterm2": 75,
      "scanScore": 54,
      "digitalScore": null,
      "weakUnits": [
        "3-1",
        "2-3",
        "2-2"
      ]
    },
    {
      "className": "815",
      "grade": 8,
      "seat": 24,
      "key": "815-24",
      "score": 29.3,
      "tier": "C",
      "midterm1": 49.0,
      "midterm2": 43,
      "scanScore": 5,
      "digitalScore": null,
      "weakUnits": [
        "2-2",
        "3-1",
        "3-2",
        "2-3"
      ]
    },
    {
      "className": "815",
      "grade": 8,
      "seat": 25,
      "key": "815-25",
      "score": 83.8,
      "tier": "S",
      "midterm1": 92.0,
      "midterm2": 89,
      "scanScore": 74,
      "digitalScore": null,
      "weakUnits": [
        "2-3",
        "3-2"
      ]
    },
    {
      "className": "815",
      "grade": 8,
      "seat": 26,
      "key": "815-26",
      "score": 86.4,
      "tier": "S",
      "midterm1": 96.0,
      "midterm2": 96,
      "scanScore": 72,
      "digitalScore": null,
      "weakUnits": [
        "3-2",
        "2-3"
      ]
    },
    {
      "className": "815",
      "grade": 8,
      "seat": 27,
      "key": "815-27",
      "score": 83.0,
      "tier": "S",
      "midterm1": 96.0,
      "midterm2": 85,
      "scanScore": 73,
      "digitalScore": null,
      "weakUnits": [
        "3-2",
        "2-3"
      ]
    },
    {
      "className": "815",
      "grade": 8,
      "seat": 28,
      "key": "815-28",
      "score": 43.3,
      "tier": "C",
      "midterm1": 44.0,
      "midterm2": 34,
      "scanScore": 51,
      "digitalScore": null,
      "weakUnits": [
        "3-2",
        "2-3",
        "2-2"
      ]
    },
    {
      "className": "815",
      "grade": 8,
      "seat": 29,
      "key": "815-29",
      "score": 44.4,
      "tier": "C",
      "midterm1": 36.0,
      "midterm2": 69,
      "scanScore": 28,
      "digitalScore": null,
      "weakUnits": [
        "2-2",
        "2-3",
        "3-2"
      ]
    },
    {
      "className": "815",
      "grade": 8,
      "seat": 30,
      "key": "815-30",
      "score": 70.3,
      "tier": "A",
      "midterm1": 69.0,
      "midterm2": 67,
      "scanScore": 74,
      "digitalScore": null,
      "weakUnits": [
        "2-2",
        "3-1"
      ]
    },
    {
      "className": "815",
      "grade": 8,
      "seat": 31,
      "key": "815-31",
      "score": 78.0,
      "tier": "A",
      "midterm1": 81.0,
      "midterm2": 70,
      "scanScore": 83,
      "digitalScore": null,
      "weakUnits": [
        "3-1",
        "2-2"
      ]
    },
    {
      "className": "815",
      "grade": 8,
      "seat": 32,
      "key": "815-32",
      "score": 71.8,
      "tier": "A",
      "midterm1": 71.0,
      "midterm2": 70,
      "scanScore": 74,
      "digitalScore": null,
      "weakUnits": [
        "2-3"
      ]
    }
  ]
};
