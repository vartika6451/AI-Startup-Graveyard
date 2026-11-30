import { classifyBusinessModel } from "../business-model.ts";
import type { BusinessModelClassification } from "../business-model.ts";
import type { CatalogRepo } from "../types.ts";

export interface StartupBusinessModel extends BusinessModelClassification {
  basis: "STORED" | "CLASSIFIED";
}

export class BusinessModelService {
  private catalog: CatalogRepo;

  constructor(catalog: CatalogRepo) {
    this.catalog = catalog;
  }

  classifyText(text: string): BusinessModelClassification {
    return classifyBusinessModel(text);
  }

  /** Stored businessModelType wins (curated). Otherwise the rule-based classifier runs on stored text only. */
  async forStartup(id: string): Promise<StartupBusinessModel | null> {
    const [r] = await this.catalog.getByIds([id]);
    if (!r) return null;
    if (r.businessModelType && r.businessModelType !== "UNKNOWN") {
      return { types: [r.businessModelType], primary: r.businessModelType, confidence: "high", matchedSignals: [], basis: "STORED" };
    }
    const c = classifyBusinessModel([r.businessModel, r.revenueModel, r.description].filter(Boolean).join(" "));
    return { ...c, basis: "CLASSIFIED" };
  }
}
