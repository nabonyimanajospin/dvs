import os
import re

directory = r"c:\Users\FH Technology Ltd\Desktop\DVS\dvs-project\dvs-backend\app"

for root, _, files in os.walk(directory):
    for file in files:
        if not file.endswith(".py"):
            continue
        filepath = os.path.join(root, file)
        
        with open(filepath, "r", encoding="utf-8") as f:
            content = f.read()

        if "except Exception:" in content:
            lines = content.split('\n')
            new_lines = []
            for line in lines:
                match = re.match(r'^([ \t]*)except Exception:$', line)
                if match:
                    indent = match.group(1)
                    new_lines.append(f"{indent}except Exception as e:")
                    # Check if next line has logging. If not, we will insert it, but it's hard to know.
                    # We'll just insert a logger statement assuming `logger` is imported. If not, we'll use `import logging; logging.error`
                    new_lines.append(f"{indent}    import logging; logging.getLogger(__name__).error(\"Unhandled exception: %s\", e, exc_info=True)")
                else:
                    new_lines.append(line)
            
            with open(filepath, "w", encoding="utf-8") as f:
                f.write('\n'.join(new_lines))
                print(f"Fixed {filepath}")
