from __future__ import annotations
from typing import Literal
from pydantic import BaseModel, Field, ConfigDict


class CostInput(BaseModel):
    model_config = ConfigDict(extra="forbid")
    planned: float = Field(15_000, ge=0)
    failure: float = Field(120_000, ge=0)
    downtime_per_hour: float = Field(40_000, ge=0)
    planned_hours: float = Field(2, ge=0)
    unplanned_hours: float = Field(12, ge=0)


class DecisionRequest(CostInput):
    machine_id: str
    asof: int = Field(ge=0)
    rul_method: Literal["exponential", "foundation"] = "exponential"


class DecisionResponse(BaseModel):
    machine_id: str
    cursor: int
    status: str
    recommended_service_at_hours: float
    expected_cost: float
    rul_median_hours: float
    rul_lower_hours: float
    rul_upper_hours: float
