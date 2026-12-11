interface InputProps {
    placeholder?: string;
    onChange?: (e: any) => void;
    value?: string;
    class?: string;
    type?: string;
    label?: string;
    fullWidth?: boolean;
}

export const Input = (props: InputProps) => {
    if (props.label) {
        return (
            <div className={`input-group ${props.class || ''}`}>
                <label className="input-label">{props.label}</label>
                <input
                    className="input-field"
                    placeholder={props.placeholder}
                    onChange={props.onChange}
                    type={props.type}
                    value={props.value}
                />
            </div>
        );
    }

    return (
        <input
            className={`input ${props.class || ''}`}
            placeholder={props.placeholder}
            onChange={props.onChange}
            type={props.type}
            value={props.value}
            style={props.fullWidth ? { width: '100%' } : {}}
        />
    );
};
