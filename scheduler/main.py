import sys
import json
import traceback
from models import SchedulerInput, SchedulerOutput, Diagnostic
from scheduler import solve_timetable

def main():
    try:
        input_data_str = sys.stdin.read()
        if not input_data_str.strip():
            # Missing input
            out = SchedulerOutput(status="ERROR", diagnostics=[
                Diagnostic(code="EMPTY_INPUT", message="No input provided on STDIN.")
            ])
            print(out.model_dump_json(exclude_none=True))
            sys.exit(1)
            
        input_dict = json.loads(input_data_str)
        data = SchedulerInput(**input_dict)
        
        output = solve_timetable(data)
        
        # Write exact JSON to stdout
        print(output.model_dump_json(exclude_none=True))
        
    except json.JSONDecodeError as e:
        print(f"JSON Decode Error: {e}", file=sys.stderr)
        out = SchedulerOutput(status="ERROR", diagnostics=[
            Diagnostic(code="INVALID_JSON", message=str(e))
        ])
        print(out.model_dump_json(exclude_none=True))
        
    except Exception as e:
        traceback.print_exc(file=sys.stderr)
        out = SchedulerOutput(status="ERROR", diagnostics=[
            Diagnostic(code="SCHEDULER_RUNTIME_ERROR", message=str(e))
        ])
        print(out.model_dump_json(exclude_none=True))

if __name__ == "__main__":
    main()
