import { withBasecampCors } from "../_shared/basecamp_cors.ts";
import {createSupplementalRefreshHandler} from "./handler.ts";
Deno.serve(withBasecampCors(createSupplementalRefreshHandler()));
