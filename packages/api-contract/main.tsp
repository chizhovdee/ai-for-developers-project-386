import "@typespec/http";

using TypeSpec.Http;

@service(#{ title: "Calendar Calls API" })
namespace CalendarCalls;

/** Successful application health response. */
model HealthResponse {
  status: "ok";
}

/** Check whether the application is responding to HTTP requests. */
@get
@route("/api/health")
op getHealth(): HealthResponse;

/** Text is trimmed before validation; case is never changed. */
model CreateMeetingType {
  /** 1–64 lowercase Latin letters/digits, with single internal hyphens. */
  @minLength(1) @maxLength(64)
  @pattern("^[a-z0-9]+(-[a-z0-9]+)*$")
  code: string;
  @minLength(1) @maxLength(100)
  name: string;
  @minLength(1) @maxLength(2000)
  description: string;
  /** Integer minutes, divisible by five. */
  @minValue(5) @maxValue(480)
  durationMinutes: int32;
}

model MeetingType extends CreateMeetingType {
  @minValue(1)
  id: safeint;
}

model MeetingTypeList {
  items: MeetingType[];
}

model FieldError {
  field: string;
  message: string;
}

model ApiError {
  code: string;
  message: string;
  fieldErrors?: FieldError[];
}

@error model ValidationError {
  @statusCode statusCode: 400;
  @body body: ApiError;
}
@error model NotFoundError {
  @statusCode statusCode: 404;
  @body body: ApiError;
}
@error model ConflictError {
  @statusCode statusCode: 409;
  @body body: ApiError;
}
@error model StorageError {
  @statusCode statusCode: 503;
  @body body: ApiError;
}
@error model InternalError {
  @statusCode statusCode: 500;
  @body body: ApiError;
}

/** List available types in creation order. */
@get @route("/api/meeting-types")
op listMeetingTypes(): MeetingTypeList | StorageError | InternalError;

/** Create a type; duplicate names are allowed, codes are unique. */
@post @route("/api/meeting-types")
op createMeetingType(@body body: CreateMeetingType): {
  @statusCode statusCode: 201;
  @body body: MeetingType;
} | ValidationError | ConflictError | StorageError | InternalError;

/** Read an available type by its public code. */
@get @route("/api/meeting-types/by-code/{code}")
op getMeetingTypeByCode(@path code: string): MeetingType | ValidationError | NotFoundError | StorageError | InternalError;

/** Unambiguous UTC instants, with milliseconds and a Z suffix. */
model Slot {
  startsAt: string;
  endsAt: string;
}

model Availability {
  serverNow: string;
  ownerTimeZone: "Europe/Moscow";
  /** Inclusive YYYY-MM-DD dates in the owner's zone. */
  windowStartDate: string;
  windowEndDate: string;
  /** Chronologically ordered; no slot is held by reading availability. */
  slots: Slot[];
}

@get @route("/api/meeting-types/{id}/availability")
op getAvailability(@path @minValue(1) id: safeint): Availability | ValidationError | NotFoundError | StorageError | InternalError;
