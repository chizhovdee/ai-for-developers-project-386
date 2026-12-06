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
