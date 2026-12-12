import { Applet } from "pixiedust";
import TrainSign from "./widgets/TrainSign";
import { fetchStation } from "./api/fetchTrainTimes";
import { Direction, Station } from "./api/types";
import { Theme, themeTrain } from "./data/themes";

type NYCTrainSignAppletSchema = {
  stationId: Station["id"];
  direction: Direction;
  /**
   * In season, a made-up train replaces the second real arrival, sorted
   * into place by its arrival time. See data/themes.ts.
   */
  theme?: Theme;
};

class NYCTrainSignApplet extends Applet {
  // Abstract
  public id = "nyctrainsign";
  public isDone = false;
  public isActive = false;

  // Config Options
  private stationId: Station["id"];
  private direction: Direction;
  private theme?: Theme;

  // Train data
  private station?: Station;

  // Pixiedust Components
  private sign?: TrainSign;

  constructor(canvas: HTMLCanvasElement, config: NYCTrainSignAppletSchema) {
    super(canvas);
    const { stationId, direction, theme } = config;
    this.stationId = stationId;
    this.direction = direction;
    this.theme = theme;
  }

  async setup() {
    try {
      // Fetch train times
      this.station = await fetchStation(this.stationId);
      this.isActive = true;

      const trains =
        this.direction === Direction.NORTH
          ? this.station.northbound
          : this.station.southbound;

      if (trains.length > 0) {
        const real = trains.shift();
        const fake = this.theme && themeTrain(this.theme);
        // Keep arrival order, as the real sign does
        const [topTrain, bottomTrain] = fake
          ? [real, fake].sort(
              (a, b) => a!.arrivalTime.getTime() - b!.arrivalTime.getTime()
            )
          : [real, trains.shift()];
        this.sign = new TrainSign({
          ctx: this.ctx,
          topTrain,
          bottomTrain,
        });

        await this.sign.setup();
      }
    } catch (e) {
      console.error("nyctrainsign setup error:", (e as Error).message);
    }
  }

  draw() {
    if (!this.sign) return;

    this.sign.draw();

    this.isDone = this.sign.isDone;
  }
}

export default NYCTrainSignApplet;

export { Direction, Station };
export type { Theme };
