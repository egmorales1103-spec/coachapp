export type LoadTicket = { all: number; followUps: number };

export class LoadRequests {
  private latest: LoadTicket = { all: 0, followUps: 0 };

  startAll(): LoadTicket {
    this.latest = { all: this.latest.all + 1, followUps: this.latest.followUps + 1 };
    return this.latest;
  }

  startFollowUps(): LoadTicket {
    this.latest = { ...this.latest, followUps: this.latest.followUps + 1 };
    return this.latest;
  }

  isLatestAll(ticket: LoadTicket): boolean {
    return ticket.all === this.latest.all;
  }

  isLatestFollowUps(ticket: LoadTicket): boolean {
    return ticket.followUps === this.latest.followUps;
  }
}
