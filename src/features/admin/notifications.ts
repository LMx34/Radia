// Stub for /feature notification-reconfirm: replaced by the implementation.
export type NotificationStats = {
  people: number;
  confirmed: number;
  later: number;
  declined: number;
  noAnswer: number;
  lost: number;
  devices: { apple: number; google: number; other: number };
  switchedOff: {
    reminder: number;
    reveal: number;
    friend_request: number;
    request_accepted: number;
    comment: number;
    mix: number;
  };
};

// Stub for /feature notification-reconfirm: replaced by the implementation.
export function answerSlices(stats: NotificationStats): { label: string; count: number; percent: number }[] {
  void stats;
  return [];
}
